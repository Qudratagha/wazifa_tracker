import { useState, useEffect } from "react";

export default function useWazifaTracker() {
  const defaultWazifaData = [
    { name: "La ilaha illallah", completed: false, type: "simple" },
    { name: "Darood Sharif", completed: false, type: "simple" },
  ];

  const [wazifas, setWazifas] = useState([]);
  const [filter, setFilter] = useState("all");
  const [maghribTime, setMaghribTime] = useState("18:00");
  const [lastReset, setLastReset] = useState("");

  // -----------------------------------
  // Load saved data from localStorage
  // -----------------------------------
  useEffect(() => {
    const saved = localStorage.getItem("wazifaData");
    const savedReset = localStorage.getItem("lastResetDate");
    const savedMaghrib = localStorage.getItem("maghribTime");

    if (saved) setWazifas(JSON.parse(saved));
    else setWazifas(defaultWazifaData);

    if (savedReset) setLastReset(savedReset);
    else {
      const id = getIslamicDayId(new Date());
      setLastReset(id);
      localStorage.setItem("lastResetDate", id);
    }

    if (savedMaghrib) setMaghribTime(savedMaghrib);
  }, []);

  // -----------------------------------
  // Save changes automatically
  // -----------------------------------
  useEffect(() => {
    localStorage.setItem("wazifaData", JSON.stringify(wazifas));
  }, [wazifas]);

  // -----------------------------------
  // Islamic day reset logic
  // -----------------------------------
  useEffect(() => {
    const now = new Date();
    const id = getIslamicDayId(now);

    if (id !== lastReset) {
      resetAll();
      setLastReset(id);
      localStorage.setItem("lastResetDate", id);
    }
  }, [maghribTime]);

  const getIslamicDayId = (date) => {
    const [hStr, mStr] = maghribTime.split(":");
    const maghrib = new Date(date);
    maghrib.setHours(parseInt(hStr), parseInt(mStr), 0, 0);

    return date >= maghrib
      ? date.toDateString()
      : new Date(date.getTime() - 24 * 3600 * 1000).toDateString();
  };

  const resetAll = () => {
    setWazifas((list) =>
      list.map((w) => ({
        ...w,
        completed: false,
        currentCount: 0,
      }))
    );
  };

  // -----------------------------------
  // Add new wazifa
  // -----------------------------------
  const addWazifa = (name, type, options) => {
    const newW = { name, completed: false, type };

    if (type === "count") {
      newW.currentCount = 0;
      newW.targetCount = options.targetCount;
    }

    if (type === "muraqaba") {
      newW.durationMinutes = options.duration;
      newW.remainingMs = options.duration * 60 * 1000;
      newW.state = "pending";
    }

    setWazifas((old) => [...old, newW]);
  };

  // -----------------------------------
  // Toggle completion
  // -----------------------------------
  const toggle = (index) => {
    setWazifas((list) =>
      list.map((w, i) =>
        i === index
          ? {
              ...w,
              completed: true,
              currentCount: w.targetCount || w.currentCount,
            }
          : w
      )
    );
  };

  // -----------------------------------
  // Delete
  // -----------------------------------
  const remove = (index) => {
    setWazifas((list) => list.filter((_, i) => i !== index));
  };

  // -----------------------------------
  // Count update
  // -----------------------------------
  const updateCount = (index, count) => {
    setWazifas((list) =>
      list.map((w, i) =>
        i === index
          ? {
              ...w,
              currentCount: count,
              completed: count >= w.targetCount,
            }
          : w
      )
    );
  };

  // -----------------------------------
  // Filtered list
  // -----------------------------------
  const filtered = wazifas.filter((w) => {
    if (filter === "all") return true;
    if (filter === "simple") return w.type === "simple";
    if (filter === "count") return w.type === "count";
    if (filter === "muraqaba") return w.type === "muraqaba";
    if (filter === "pending") return !w.completed;
    if (filter === "completed") return w.completed;
    return true;
  });

  return {
    wazifas,
    filtered,
    filter,
    setFilter,
    maghribTime,
    setMaghribTime,
    addWazifa,
    toggle,
    remove,
    updateCount,
  };
}
