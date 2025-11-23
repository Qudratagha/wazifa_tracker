import { useEffect, useMemo, useState } from "react";
import "./App.css";

// ----------------- Helpers & defaults -----------------

const DEFAULT_WAZIFAS = [
  { name: "La ilaha illallah", completed: false, type: "simple" },
  { name: "Darood Sharif", completed: false, type: "simple" },
];

function formatDateLong(date) {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatTime12h(hhmm) {
  if (!hhmm) return "6:00 PM";
  let [h, m] = hhmm.split(":").map(Number);
  if (isNaN(h)) return "6:00 PM";
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return `${String(h).padStart(2, "0")}:${String(m || 0).padStart(2, "0")} ${ampm}`;
}

function getIslamicDayId(date, maghribTime = "18:00") {
  const [hStr, mStr] = (maghribTime || "18:00").split(":");
  const h = parseInt(hStr, 10) || 18;
  const m = parseInt(mStr, 10) || 0;

  const maghrib = new Date(date);
  maghrib.setHours(h, m, 0, 0);

  const idDate = date >= maghrib ? date : new Date(date.getTime() - 24 * 60 * 60 * 1000);
  return idDate.toDateString();
}

// ----------------- Main App -----------------

function App() {
  // core state
  const [wazifas, setWazifas] = useState([]);
  const [lastResetDate, setLastResetDate] = useState("");
  const [maghribTime, setMaghribTime] = useState("18:00");
  const [currentFilter, setCurrentFilter] = useState("all");

  // modals & form fields
  const [showAddModal, setShowAddModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [showCountModal, setShowCountModal] = useState(false);
  const [showMaghribModal, setShowMaghribModal] = useState(false);

  const [newWazifaName, setNewWazifaName] = useState("");
  const [newWazifaType, setNewWazifaType] = useState("simple");
  const [newTargetCount, setNewTargetCount] = useState("");
  const [newDurationMinutes, setNewDurationMinutes] = useState("");

  // count modal editing
  const [editingCountIndex, setEditingCountIndex] = useState(null);
  const [editingCountValue, setEditingCountValue] = useState(0);

  // reminders
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [reminderTime, setReminderTime] = useState("18:00");
  const [reminderInterval, setReminderInterval] = useState("60");

  // simple in-app notification text
  const [notificationText, setNotificationText] = useState("");

  // ----------------- Load from localStorage on first mount -----------------

  useEffect(() => {
    const saved = localStorage.getItem("wazifaData");
    const savedDate = localStorage.getItem("lastResetDate");
    const savedMaghrib = localStorage.getItem("maghribTime");
    const savedRemindersEnabled = localStorage.getItem("remindersEnabled");
    const savedReminderTime = localStorage.getItem("reminderTime");
    const savedReminderInterval = localStorage.getItem("reminderInterval");

    let initialMaghrib = savedMaghrib || "18:00";
    setMaghribTime(initialMaghrib);

    let data;
    if (saved) {
      try {
        data = JSON.parse(saved);
      } catch {
        data = null;
      }
    }

    let normalized = (data || DEFAULT_WAZIFAS).map((w) => {
      const copy = { ...w };

      if (!copy.type) copy.type = "simple";

      if (copy.type === "muraqaba") {
        copy.durationMinutes =
          typeof copy.durationMinutes === "number" && copy.durationMinutes > 0
            ? copy.durationMinutes
            : 15;
        copy.remainingMs =
          typeof copy.remainingMs === "number" && copy.remainingMs >= 0
            ? copy.remainingMs
            : copy.durationMinutes * 60 * 1000;
        if (!copy.state) copy.state = copy.completed ? "completed" : "pending";
        copy.lastTick = null;
      }

      if (copy.type === "count") {
        copy.currentCount = typeof copy.currentCount === "number" ? copy.currentCount : 0;
        copy.targetCount =
          typeof copy.targetCount === "number" && copy.targetCount > 0
            ? copy.targetCount
            : 0;
      }

      return copy;
    });

    const todayId = getIslamicDayId(new Date(), initialMaghrib);
    const lastId = savedDate || "";

    if (!savedDate || lastId !== todayId) {
      // new day – reset counts & completed flags
      normalized = resetDailyCounts(normalized, initialMaghrib, todayId);
    }

    setWazifas(normalized);
    setLastResetDate(todayId);

    // reminders
    if (savedRemindersEnabled === "true") {
      setRemindersEnabled(true);
    }
    if (savedReminderTime) {
      setReminderTime(savedReminderTime);
    }
    if (savedReminderInterval) {
      setReminderInterval(savedReminderInterval);
    }
  }, []);

  // ----------------- Persist whenever relevant state changes -----------------

  useEffect(() => {
    localStorage.setItem("wazifaData", JSON.stringify(wazifas));
    localStorage.setItem("lastResetDate", lastResetDate);
    localStorage.setItem("maghribTime", maghribTime);
  }, [wazifas, lastResetDate, maghribTime]);

  useEffect(() => {
    localStorage.setItem("remindersEnabled", remindersEnabled ? "true" : "false");
    localStorage.setItem("reminderTime", reminderTime);
    localStorage.setItem("reminderInterval", reminderInterval);
  }, [remindersEnabled, reminderTime, reminderInterval]);

  // ----------------- Islamic day auto-reset (check every minute) -----------------

  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      const currentId = getIslamicDayId(now, maghribTime);
      if (currentId !== lastResetDate) {
        const updated = resetDailyCounts(wazifas, maghribTime, currentId);
        setWazifas(updated);
        setLastResetDate(currentId);
      }
    }, 60 * 1000);

    return () => clearInterval(interval);
  }, [lastResetDate, maghribTime, wazifas]);

  // ----------------- Muraqaba timer (tick every second when running) -----------------

  useEffect(() => {
    const hasRunning = wazifas.some(
      (w) => w.type === "muraqaba" && w.state === "running"
    );
    if (!hasRunning) return;

    const timer = setInterval(() => {
      setWazifas((prev) => {
        const now = Date.now();
        let changed = false;
        const next = prev.map((w) => {
          if (w.type !== "muraqaba" || w.state !== "running") return w;

          const lastTick = w.lastTick || now;
          const elapsed = now - lastTick;
          const remaining = Math.max(0, (w.remainingMs ?? 0) - elapsed);

          const updated = {
            ...w,
            remainingMs: remaining,
            lastTick: now,
          };

          if (remaining <= 0) {
            changed = true;
            updated.remainingMs = 0;
            updated.state = "completed";
            updated.completed = true;
            updated.lastTick = null;
          }

          return updated;
        });

        if (changed) {
          setTimeout(() => {
            alert("Muraqaba completed!");
          }, 0);
        }

        return next;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [wazifas]);

  // ----------------- Reminder interval -----------------

  useEffect(() => {
    if (!remindersEnabled) return;
    const minutes = parseInt(reminderInterval || "60", 10) || 60;
    const ms = minutes * 60 * 1000;

    const id = setInterval(() => {
      checkAndShowReminder();
    }, ms);

    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remindersEnabled, reminderInterval, wazifas, reminderTime]);

  // ----------------- Derived values -----------------

  const filteredWazifas = useMemo(() => {
    switch (currentFilter) {
      case "simple":
        return wazifas.filter((w) => w.type === "simple");
      case "count":
        return wazifas.filter((w) => w.type === "count");
      case "muraqaba":
        return wazifas.filter((w) => w.type === "muraqaba");
      case "pending":
        return wazifas.filter((w) => !w.completed);
      case "completed":
        return wazifas.filter((w) => w.completed);
      default:
        return wazifas;
    }
  }, [wazifas, currentFilter]);

  const completedCount = useMemo(
    () => wazifas.filter((w) => w.completed).length,
    [wazifas]
  );

  // ----------------- Core logic functions -----------------

  function resetDailyCounts(list, maghrib, islamicDayId) {
    const updated = list.map((w) => {
      const copy = { ...w };
      copy.completed = false;

      if (copy.type === "muraqaba") {
        const duration = copy.durationMinutes || 15;
        copy.state = "pending";
        copy.remainingMs = duration * 60 * 1000;
        copy.lastTick = null;
      }

      if (copy.type === "count") {
        copy.currentCount = 0;
      }

      return copy;
    });

    localStorage.setItem("wazifaData", JSON.stringify(updated));
    localStorage.setItem("lastResetDate", islamicDayId);
    localStorage.setItem("maghribTime", maghrib);
    return updated;
  }

  function handleAddWazifa() {
    const name = newWazifaName.trim();
    if (!name) {
      alert("Please enter a wazifa name");
      return;
    }

    let newItem = {
      name,
      completed: false,
      type: newWazifaType,
    };

    if (newWazifaType === "muraqaba") {
      const minutes = parseInt(newDurationMinutes || "0", 10);
      if (!minutes || minutes <= 0) {
        alert("Please enter a valid muraqaba duration in minutes");
        return;
      }
      newItem.durationMinutes = minutes;
      newItem.remainingMs = minutes * 60 * 1000;
      newItem.state = "pending";
      newItem.lastTick = null;
    }

    if (newWazifaType === "count") {
      const target = parseInt(newTargetCount || "0", 10);
      if (!target || target <= 0) {
        alert("Please enter a valid target count");
        return;
      }
      newItem.currentCount = 0;
      newItem.targetCount = target;
    }

    setWazifas((prev) => [...prev, newItem]);

    // reset modal form
    setNewWazifaName("");
    setNewWazifaType("simple");
    setNewTargetCount("");
    setNewDurationMinutes("");
    setShowAddModal(false);

    if (navigator.vibrate) {
      navigator.vibrate(100);
    }
  }

  function handleToggleWazifa(index) {
    setWazifas((prev) =>
      prev.map((w, i) => {
        if (i !== index) return w;
        if (w.completed) return w; // already completed, don't toggle back

        const updated = { ...w };
        if (updated.type === "count") {
          updated.currentCount = updated.targetCount || updated.currentCount;
        }
        updated.completed = true;
        if (updated.type === "muraqaba") {
          updated.state = "completed";
          updated.remainingMs = 0;
          updated.lastTick = null;
        }
        if (navigator.vibrate) {
          navigator.vibrate(50);
        }
        return updated;
      })
    );
  }

  function handleDeleteWazifa(index) {
    if (!window.confirm("Are you sure you want to delete this wazifa?")) return;
    setWazifas((prev) => prev.filter((_, i) => i !== index));
  }

  function handlePauseMuraqaba(index) {
    setWazifas((prev) =>
      prev.map((w, i) => {
        if (i !== index || w.type !== "muraqaba" || w.state !== "running")
          return w;

        const now = Date.now();
        const elapsed = now - (w.lastTick || now);
        const remaining = Math.max(0, (w.remainingMs ?? 0) - elapsed);

        return {
          ...w,
          remainingMs: remaining,
          state: "paused",
          lastTick: null,
        };
      })
    );
  }

  function handleResumeMuraqaba(index) {
    setWazifas((prev) =>
      prev.map((w, i) => {
        if (i !== index || w.type !== "muraqaba") return w;

        if (w.state === "running" || w.completed) return w;

        const remaining =
          w.remainingMs == null || w.remainingMs <= 0
            ? (w.durationMinutes || 15) * 60 * 1000
            : w.remainingMs;

        return {
          ...w,
          remainingMs: remaining,
          state: "running",
          lastTick: Date.now(),
        };
      })
    );
  }

  function handleOpenCountModal(index) {
    const w = wazifas[index];
    if (!w || w.type !== "count") return;

    setEditingCountIndex(index);
    setEditingCountValue(w.currentCount || 0);
    setShowCountModal(true);
  }

  function handleQuickAddCount(amount) {
    setEditingCountValue((prev) => prev + amount);
  }

  function handleSaveCount() {
    if (editingCountIndex == null) return;

    setWazifas((prev) =>
      prev.map((w, i) => {
        if (i !== editingCountIndex || w.type !== "count") return w;

        let current = editingCountValue || 0;
        const target = w.targetCount || 0;
        if (target > 0 && current > target) current = target;

        return {
          ...w,
          currentCount: current,
          completed: target > 0 && current >= target,
        };
      })
    );

    setShowCountModal(false);
    setEditingCountIndex(null);
  }

  function handleSaveMaghribTime() {
    const input = document.getElementById("maghribTimeInput");
    const value = input?.value || maghribTime;
    if (!value) {
      alert("Please enter a valid Maghrib time");
      return;
    }
    setMaghribTime(value);

    const todayId = getIslamicDayId(new Date(), value);
    if (todayId !== lastResetDate) {
      const updated = resetDailyCounts(wazifas, value, todayId);
      setWazifas(updated);
      setLastResetDate(todayId);
    }

    setShowMaghribModal(false);
  }

  function checkAndShowReminder() {
    const pending = wazifas.filter((w) => !w.completed);
    if (pending.length === 0) return;

    const now = new Date();
    const [h, m] = (reminderTime || "18:00").split(":").map(Number);
    const reminderDateTime = new Date();
    reminderDateTime.setHours(h || 18, m || 0, 0, 0);

    if (now >= reminderDateTime) {
      const text =
        pending.length === 1
          ? `"${pending[0].name}" is still pending today!`
          : `You have ${pending.length} wazifas pending today!`;

      setNotificationText(text);
      setTimeout(() => setNotificationText(""), 5000);

      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("📿 Wazifa Reminder", {
          body: text,
        });
      }
    }
  }

  function handleToggleReminders(enabled) {
    if (enabled && "Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
    setRemindersEnabled(enabled);
  }

  // ----------------- JSX -----------------

  const today = new Date();

  return (
    <>
      <div className="container">
        <div className="controls-container">
          <button
            className="btn-main btn-add"
            onClick={() => setShowAddModal(true)}
          >
            ➕ Add New Wazifa
          </button>
          <button
            className="btn-main btn-reminders"
            onClick={() => setShowReminderModal(true)}
          >
            ⏰ Reminders
          </button>
        </div>

        <div className="date-display">
          <h2>{formatDateLong(today)}</h2>
          <p className="islamic-info">
            Islamic day resets at
            <button
              id="maghrib-time-display"
              className="maghrib-time-btn"
              onClick={() => setShowMaghribModal(true)}
            >
              {formatTime12h(maghribTime)}
            </button>
          </p>
        </div>

        {/* Filter bar */}
        <div className="filter-bar-wrapper">
          <div className="filter-bar">
            {[
              ["all", "All"],
              ["simple", "Simple"],
              ["count", "Count-based"],
              ["muraqaba", "Muraqaba"],
              ["pending", "Pending"],
              ["completed", "Completed"],
            ].map(([key, label]) => (
              <button
                key={key}
                className={
                  "filter-pill" + (currentFilter === key ? " active" : "")
                }
                onClick={() => setCurrentFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Wazifa cards */}
        <div id="wazifa-container">
          {filteredWazifas.length === 0 ? (
            <div
              className="wazifa-card"
              style={{ textAlign: "center", color: "#7f8c8d" }}
            >
              <h3>No wazifas found</h3>
              <p>Try changing the filter or add a new wazifa.</p>
            </div>
          ) : (
            filteredWazifas.map((w, idx) => {
              const globalIndex = wazifas.indexOf(w);
              const cardClass =
                "wazifa-card " + (w.completed ? "completed" : "pending");

              let typeLabel = "Simple";
              if (w.type === "muraqaba") typeLabel = "Muraqaba";
              if (w.type === "count") typeLabel = "Count-based";

              let statusText = "";
              let statusClass = "";
              if (w.type === "muraqaba") {
                if (w.state === "completed" || w.completed) {
                  statusText = "✅ Completed (Muraqaba)";
                  statusClass = "status-completed";
                } else if (w.state === "running") {
                  statusText = "🧘 In progress (Muraqaba)";
                  statusClass = "status-pending";
                } else if (w.state === "paused") {
                  statusText = "⏸ Paused (Muraqaba)";
                  statusClass = "status-pending";
                } else {
                  statusText = "⏳ Pending";
                  statusClass = "status-pending";
                }
              } else if (w.type === "count") {
                if (w.completed) {
                  statusText = "✅ Completed";
                  statusClass = "status-completed";
                } else {
                  statusText = "⏳ Pending";
                  statusClass = "status-pending";
                }
              } else {
                statusText = w.completed ? "✅ Completed" : "⏳ Pending";
                statusClass = w.completed
                  ? "status-completed"
                  : "status-pending";
              }

              const muraqabaMeta =
                w.type === "muraqaba" ? (
                  <div className="muraqaba-meta">
                    <div>
                      Duration:{" "}
                      <strong>{w.durationMinutes || 15} min</strong>
                    </div>
                    <div>
                      Remaining:{" "}
                      <strong>
                        {formatRemaining(
                          w.remainingMs ??
                            (w.durationMinutes || 15) * 60 * 1000
                        )}
                      </strong>
                    </div>
                  </div>
                ) : null;

              const countMeta =
                w.type === "count" ? (
                  <div className="count-meta">
                    Progress:{" "}
                    <strong>
                      {w.currentCount || 0} / {w.targetCount || 0}
                    </strong>
                  </div>
                ) : null;

              return (
                <div key={idx} className={cardClass}>
                  <div className="wazifa-header-row">
                    <span className="wazifa-type-label">{typeLabel}</span>
                    <button
                      className="delete-pill"
                      onClick={() => handleDeleteWazifa(globalIndex)}
                    >
                      ×
                    </button>
                  </div>
                  <div className="wazifa-content">
                    <div className="checkbox-container">
                      <input
                        type="checkbox"
                        className="wazifa-checkbox"
                        checked={w.completed}
                        disabled={w.completed}
                        onChange={() => handleToggleWazifa(globalIndex)}
                      />
                    </div>
                    <div className="wazifa-info">
                      <div className="wazifa-name">{w.name}</div>
                      <div className={`wazifa-status ${statusClass}`}>
                        {statusText}
                      </div>
                      {muraqabaMeta}
                      {countMeta}
                    </div>
                  </div>
                  <div className="wazifa-actions">
                    {w.type === "muraqaba" && !w.completed && (
                      <>
                        {(w.state === "pending" ||
                          w.state === "paused") && (
                          <button
                            className="btn-timer btn-timer-primary"
                            onClick={() =>
                              handleResumeMuraqaba(globalIndex)
                            }
                          >
                            ▶ Start
                          </button>
                        )}
                        {w.state === "running" && (
                          <button
                            className="btn-timer btn-timer-secondary"
                            onClick={() =>
                              handlePauseMuraqaba(globalIndex)
                            }
                          >
                            ⏸ Pause
                          </button>
                        )}
                      </>
                    )}

                    {w.type === "count" && (
                      <button
                        className="btn-count"
                        onClick={() =>
                          handleOpenCountModal(globalIndex)
                        }
                      >
                        ✏️ Edit Count
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Footer summary */}
      <div className="footer">
        <div className="summary">
          Completed: {completedCount}/{wazifas.length}
        </div>
      </div>

      {/* Simple notification bubble */}
      {notificationText && (
        <div className="notification">
          <strong>📿 Wazifa Reminder!</strong>
          <br />
          <span>{notificationText}</span>
        </div>
      )}

      {/* Add Wazifa Modal */}
      {showAddModal && (
        <Modal onBackdrop={() => setShowAddModal(false)}>
          <h2>➕ Add New Wazifa</h2>

          <div className="form-group">
            <label htmlFor="wazifaName">Wazifa Name:</label>
            <input
              type="text"
              id="wazifaName"
              className="form-control"
              placeholder="e.g., La ilaha illallah"
              maxLength={50}
              value={newWazifaName}
              onChange={(e) => setNewWazifaName(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label>Wazifa Type:</label>
            <div className="wazifa-type-row">
              <button
                type="button"
                className={
                  "type-option" +
                  (newWazifaType === "simple" ? " active" : "")
                }
                onClick={() => setNewWazifaType("simple")}
              >
                Simple
              </button>
              <button
                type="button"
                className={
                  "type-option" +
                  (newWazifaType === "count" ? " active" : "")
                }
                onClick={() => setNewWazifaType("count")}
              >
                Count-based
              </button>
              <button
                type="button"
                className={
                  "type-option" +
                  (newWazifaType === "muraqaba" ? " active" : "")
                }
                onClick={() => setNewWazifaType("muraqaba")}
              >
                Muraqaba
              </button>
            </div>
          </div>

          {newWazifaType === "count" && (
            <div className="form-group">
              <label htmlFor="targetCount">Target Count:</label>
              <input
                type="number"
                id="targetCount"
                className="form-control"
                placeholder="e.g., 100"
                min={1}
                max={100000}
                value={newTargetCount}
                onChange={(e) => setNewTargetCount(e.target.value)}
              />
            </div>
          )}

          {newWazifaType === "muraqaba" && (
            <div className="form-group">
              <label htmlFor="muraqabaDuration">
                Muraqaba Duration (minutes):
              </label>
              <input
                type="number"
                id="muraqabaDuration"
                className="form-control"
                placeholder="e.g., 15"
                min={1}
                max={480}
                value={newDurationMinutes}
                onChange={(e) =>
                  setNewDurationMinutes(e.target.value)
                }
              />
            </div>
          )}

          <div className="modal-buttons">
            <button
              className="modal-btn btn-cancel"
              onClick={() => setShowAddModal(false)}
            >
              Cancel
            </button>
            <button
              className="modal-btn btn-save"
              onClick={handleAddWazifa}
            >
              Save Wazifa
            </button>
          </div>
        </Modal>
      )}

      {/* Reminder Modal */}
      {showReminderModal && (
        <Modal onBackdrop={() => setShowReminderModal(false)}>
          <h2>⏰ Reminder Settings</h2>
          <div className="reminder-settings">
            <h3>Pending Wazifa Alerts</h3>
            <div className="form-group">
              <label>
                <input
                  type="checkbox"
                  checked={remindersEnabled}
                  onChange={(e) =>
                    handleToggleReminders(e.target.checked)
                  }
                />{" "}
                Enable Daily Reminders
              </label>
            </div>
            <div className="form-group">
              <label htmlFor="reminderTime">Reminder Time:</label>
              <input
                type="time"
                id="reminderTime"
                className="form-control"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="reminderInterval">Check every:</label>
              <select
                id="reminderInterval"
                className="form-control"
                value={reminderInterval}
                onChange={(e) => setReminderInterval(e.target.value)}
              >
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="120">2 hours</option>
                <option value="240">4 hours</option>
              </select>
            </div>
          </div>
          <div className="modal-buttons">
            <button
              className="modal-btn btn-cancel"
              onClick={() => setShowReminderModal(false)}
            >
              Close
            </button>
            <button
              className="modal-btn btn-save"
              onClick={() => {
                checkAndShowReminder();
                alert("Test reminder shown!");
              }}
            >
              Test Reminder
            </button>
          </div>
        </Modal>
      )}

      {/* Count Modal */}
      {showCountModal && (
        <Modal onBackdrop={() => setShowCountModal(false)}>
          <h2>🔢 Update Count</h2>
          <div className="form-group">
            <label htmlFor="currentCountInput">Current Count:</label>
            <input
              type="number"
              id="currentCountInput"
              className="form-control"
              min={0}
              value={editingCountValue}
              onChange={(e) =>
                setEditingCountValue(
                  Math.max(0, parseInt(e.target.value || "0", 10))
                )
              }
            />
          </div>
          <div className="count-display-main">
            <span id="countDisplayCurrent">{editingCountValue}</span>
            <span>/</span>
            <span id="countDisplayTarget">
              {editingCountIndex != null &&
              wazifas[editingCountIndex] &&
              wazifas[editingCountIndex].targetCount
                ? wazifas[editingCountIndex].targetCount
                : 0}
            </span>
          </div>
          <div className="count-sub">Quick add:</div>
          <div className="count-quick-buttons">
            <button
              className="count-quick-btn"
              onClick={() => handleQuickAddCount(1)}
            >
              +1
            </button>
            <button
              className="count-quick-btn"
              onClick={() => handleQuickAddCount(10)}
            >
              +10
            </button>
            <button
              className="count-quick-btn"
              onClick={() => handleQuickAddCount(100)}
            >
              +100
            </button>
          </div>
          <div className="modal-buttons">
            <button
              className="modal-btn btn-cancel"
              onClick={() => setShowCountModal(false)}
            >
              Cancel
            </button>
            <button
              className="modal-btn btn-save"
              onClick={handleSaveCount}
            >
              Update Count
            </button>
          </div>
        </Modal>
      )}

      {/* Maghrib Time Modal */}
      {showMaghribModal && (
        <Modal onBackdrop={() => setShowMaghribModal(false)}>
          <h2>🕌 Edit Maghrib Time</h2>
          <div className="form-group">
            <label htmlFor="maghribTimeInput">
              Islamic Day Start Time (Maghrib):
            </label>
            <input
              type="time"
              id="maghribTimeInput"
              className="form-control"
              defaultValue={maghribTime}
            />
            <div className="help-text">
              The Islamic day starts at Maghrib (sunset). Set your local
              Maghrib time.
            </div>
          </div>
          <div className="modal-buttons">
            <button
              className="modal-btn btn-cancel"
              onClick={() => setShowMaghribModal(false)}
            >
              Cancel
            </button>
            <button
              className="modal-btn btn-save"
              onClick={handleSaveMaghribTime}
            >
              Save Time
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

// Simple reusable modal wrapper
function Modal({ children, onBackdrop }) {
  return (
    <div className="modal" style={{ display: "flex" }} onClick={onBackdrop}>
      <div
        className="modal-content"
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        {children}
      </div>
    </div>
  );
}

// format remaining time mm:ss
function formatRemaining(ms) {
  if (ms == null) return "--:--";
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
    2,
    "0"
  )}`;
}

export default App;
