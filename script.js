                                                                // ===== TAB SWITCHING =====
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-content").forEach((tab) => {
      tab.style.display = "none";
    });
    document.getElementById(btn.dataset.tab).style.display = "block";
  });
});

// ===== CST TIME DISPLAY =====
function updateCSTTime() {
  const now = new Date();
  const options = {
    timeZone: 'America/Chicago',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  };
  const cstTime = now.toLocaleString('en-US', options);
  document.getElementById("cst-time").innerText = `Time: ${cstTime} (CST)`;
}
updateCSTTime();
setInterval(updateCSTTime, 60 * 1000);

// ===== Kp INDEX (LIVE, from API Timezone - UTC) =====
function fetchKpIndex() {
  fetch('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json')
    .then(res => {
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    })
    .then(data => {
      const latest = data[data.length - 1];
      const kp = parseFloat(latest.kp_index);

      const updateTime = new Date(latest.time_tag); // UTC timestamp from API
      const utcStr = updateTime.toUTCString().replace("GMT", "UTC");

      const cstStr = updateTime.toLocaleString('en-US', {
        timeZone: 'America/Chicago',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      });

      const now = new Date();
      const minutesAhead = Math.round((updateTime - now) / 60000);
      const forecastWarning = minutesAhead > 1
        ? `<br><em style="color:#ffcc00;">⚠️ Note: This reading may be a forecast ~${minutesAhead} minutes ahead of real time.</em>`
        : "";

      const risk =
        kp < 4 ? "Low 🌤️" :
        kp < 6 ? "Moderate ⚠️" :
        "High 🚨";

      // UPDATE UI
      const riskElem = document.getElementById("risk");
      const indexElem = document.getElementById("kp-index");
      const detailElem = document.getElementById("details");

      if (riskElem && indexElem && detailElem) {
        riskElem.textContent = `Risk: ${risk}`;
        indexElem.textContent = `Current Kp Index: ${kp}`;
        detailElem.innerHTML = `
          Kp = ${kp}<br>
          🕒 UTC: ${utcStr}<br>
          🕒 CST: ${cstStr}
          ${forecastWarning}
        `;
      } else {
        console.warn("One or more Kp elements not found in HTML.");
      }
    })
    .catch(err => {
      console.error("Kp Index Fetch Error:", err);
      const indexElem = document.getElementById("kp-index");
      const riskElem = document.getElementById("risk");
      const detailElem = document.getElementById("details");
      if (indexElem) indexElem.textContent = "Failed to load Kp Index.";
      if (riskElem) riskElem.textContent = "Risk: Unknown";
      if (detailElem) detailElem.textContent = "...";
    });
}

// ===== SOLAR WIND (Plasma) =====
async function getSolarWind() {
  try {
    const res = await fetch('https://services.swpc.noaa.gov/products/solar-wind/plasma-1-day.json');
    const data = await res.json();

    const headers = data[0];
    const last = data[data.length - 1];

    const speed = parseFloat(last[headers.indexOf("speed")]) || 0;
    const density = parseFloat(last[headers.indexOf("density")]) || 0;
    const temperature = parseFloat(last[headers.indexOf("temperature")]) || 0;

    const msg = (speed > 600 || density > 10)
      ? `<strong style="color:#ff6666;">⚠️ High solar wind conditions detected.</strong>`
      : `<span style="color:#66ffcc;">🟢 Normal solar wind conditions.</span>`;

    document.getElementById("solarwind-output").innerHTML = `
      <h3>Solar Wind 🌬️</h3>
      <p>Speed: ${speed} km/s</p>
      <p>Density: ${density} p/cm³</p>
      <p>Temperature: ${temperature.toLocaleString()} K</p>
      <p>${msg}</p>
    `;
  } catch (err) {
    console.error("Solar Wind Error", err);
    document.getElementById("solarwind-output").innerHTML =
      "<p style='color:#ff8888;'>Failed to load solar wind data.</p>";
  }
}
async function getLatestFlare() {
  try {
    const res = await fetch(`https://services.swpc.noaa.gov/json/goes/primary/xray-flares-latest.json`);
    const data = await res.json();

    if (!data || data.length === 0 || !data[0].classType) {
      document.getElementById("flare-output").innerHTML = "<p>No recent solar flares detected.</p>";
      return;
    }

    const latest = data[0];
    const classType = latest.classType;
    const peakTimeUTC = new Date(latest.time_tag);
    const peakTimeCST = peakTimeUTC.toLocaleString('en-US', {
      timeZone: 'America/Chicago',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    const impactTimeUTC = new Date(peakTimeUTC.getTime() + 8 * 60 * 1000);
    const impactTimeCST = impactTimeUTC.toLocaleString('en-US', {
      timeZone: 'America/Chicago',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    let level = "", color = "", message = "";
    if (classType.startsWith("X")) {
      level = "Extreme";
      color = "#ff4444";
      message = "⚠️ Severe impact risk. Shield satellites and reroute comms.";
    } else if (classType.startsWith("M")) {
      level = "Moderate";
      color = "#ffaa00";
      message = "⚠️ Moderate interference likely. Monitor navigation systems.";
    } else {
      level = "Minor";
      color = "#00ff99";
      message = "🟢 Low impact expected. All operations normal.";
    }

    document.getElementById("flare-output").innerHTML = `
      <h3>Solar Flare Alert ☀️</h3>
      <p><strong>Flare Class:</strong> <span style="color:${color}">${classType} (${level})</span></p>
      <p>🔺 Peak Time (UTC): ${peakTimeUTC.toUTCString().replace("GMT", "UTC")}</p>
      <p>🔺 Peak Time (CST): ${peakTimeCST}</p>
      <p>🛰️ Estimated Earth Impact: ${impactTimeCST} CST</p>
      <p style="color:${color}; font-weight:bold;">${message}</p>
    `;
  } catch (err) {
    console.error("Flare Fetch Error:", err);
    document.getElementById("flare-output").innerHTML =
      "<p style='color:#ff8888;'>Failed to load flare data.</p>";
  }
}

async function getISSLocation() {
  try {
    const res = await fetch('https://api.wheretheiss.at/v1/satellites/25544');
    const data = await res.json();
    const { latitude, longitude } = data;

    document.getElementById("iss-coords").textContent =
      `🌍 Current Position: ${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`;

    // Reverse geocode to get nearest country
    const locRes = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`);
    const locData = await locRes.json();

    const region = locData.city || locData.locality || locData.principalSubdivision || locData.countryName || "Over international waters";
    document.getElementById("iss-location-detail").textContent = `🗺️ Nearest Region: ${region}`;
  } catch (err) {
    console.error("ISS Location Error", err);
    document.getElementById("iss-coords").textContent = "Failed to fetch ISS coordinates.";
    document.getElementById("iss-location-detail").textContent = "Unable to detect region.";
  }
}

async function fetchMLPrediction() {
  const mlDiv = document.getElementById("ml-eva-output");
  mlDiv.innerHTML = "Loading EVA prediction...";

  try {
    const [kp, wind, flareClass] = await Promise.all([
      fetch("https://services.swpc.noaa.gov/json/planetary_k_index_1m.json")
        .then(res => res.json())
        .then(data => parseFloat(data[data.length - 1].kp_index)),

      fetch("https://services.swpc.noaa.gov/products/solar-wind/plasma-1-day.json")
        .then(res => res.json())
        .then(data => {
          const headers = data[0];
          const last = data[data.length - 1];
          const speed = parseFloat(last[headers.indexOf("speed")]) || 0;
          const bz = parseFloat(last[headers.indexOf("bz_gsm")] || last[headers.indexOf("bz")]) || 0;
          return { speed, bz };
        }),

      fetch("https://api.nasa.gov/DONKI/FLR?startDate=" + new Date().toISOString().split('T')[0] + "&endDate=" + new Date().toISOString().split('T')[0] + "&api_key=1hYjRU6gsNXaL53riDtoSMAmqDNGB3aOsczE77nk")
        .then(res => res.json())
        .then(flares => {
          if (!flares.length) return 0;
          const latest = flares[flares.length - 1];
          const type = latest.classType ? latest.classType.charAt(0) : "None";
          if (type === "X") return 3;
          if (type === "M") return 2;
          if (type === "C") return 1;
          return 0;
        })
    ]);

    const response = await fetch("http://127.0.0.1:5000/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kp, speed: wind.speed, bz: wind.bz, flare_class: flareClass })
    });

    const result = await response.json();
    const label = result.prediction === 1 ? "✅ EVA Conditions Safe" : "⚠️ EVA Conditions Unsafe";

    mlDiv.innerHTML = `
      <h3>Machine Learning EVA Prediction</h3>
      <p><strong>Result:</strong> ${label}</p>
      <p><strong>Inputs:</strong><br>
      Kp Index: ${kp}<br>
      Solar Wind Speed: ${wind.speed} km/s<br>
      Bz: ${wind.bz}<br>
      Flare Class: ${flareClass}</p>
    `;
  } catch (err) {
    console.error("ML EVA Fetch Error:", err);
    mlDiv.innerHTML = "<p style='color:red;'>Failed to load ML EVA prediction.</p>";
  }
}



// ===== Kp TIMELINE (Last 10 Readings) =====
async function generateTimeline() {
  try {
    const kpResp = await fetch("https://services.swpc.noaa.gov/json/planetary_k_index_1m.json");
    const kpData = await kpResp.json();
    const last10 = kpData.slice(-10).reverse();

    const timeline = document.getElementById("timeline-list");
    timeline.innerHTML = "";

    last10.forEach(entry => {
      const utcTime = new Date(entry.time_tag).toUTCString().split(" ")[4]; // Just HH:MM:SS
      const kp = entry.kp_index;
      const row = document.createElement("div");
      row.textContent = `🕒 ${utcTime} UTC → Kp: ${kp}`;
      timeline.appendChild(row);
    });
  } catch (err) {
    console.error("Timeline Error", err);
    document.getElementById("timeline-list").innerText = "Failed to load timeline data.";
  }
}

function evaluateMissionAlert(kp, speed, bz, flareClass) {
  const alertLevel = document.getElementById("alert-level");
  const rec = document.getElementById("recommendation");

  let status = "Green";
  let message = "🟢 All clear. EVA operations safe.";

  const red = (kp >= 6 && speed > 600) || ((flareClass === "X" || flareClass === "M") && bz < -5);
  const orange = kp >= 6 || speed > 600 || bz < -5 || flareClass === "X" || flareClass === "M";

  if (red) {
    status = "Red";
    message = "🔴 Danger. Postpone EVAs and seek radiation protection.";
  } else if (orange) {
    status = "Orange";
    message = "🟠 Caution advised. Monitor solar activity closely.";
  }

  alertLevel.textContent = status;
  alertLevel.style.color =
    status === "Red" ? "#ff4444" :
    status === "Orange" ? "#ffaa00" :
    "#00ff99";

  rec.textContent = message;
}


// ===== INIT =====
function initDashboard() {
  updateCSTTime();
  getLatestFlare();
  fetchKpIndex();
  getSolarWind();
  generateTimeline();
}

// ===== ISS TRACKER =====let issMap, issMarker;

let issMap, issMarker;

async function initISSMap() {
  // Delay init slightly to ensure rendering
  setTimeout(() => {
    issMap = L.map("iss-map", {
      center: [0, 0],
      zoom: 3,
      zoomControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      tap: false,
      worldCopyJump: true
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors",
      maxZoom: 6,
      minZoom: 2
    }).addTo(issMap);

    const issIcon = L.icon({
      iconUrl: "https://upload.wikimedia.org/wikipedia/commons/d/d0/International_Space_Station.svg",
      iconSize: [50, 32],
      iconAnchor: [25, 16],
    });

    issMarker = L.marker([0, 0], { icon: issIcon }).addTo(issMap);

    // Fix gray tile bug by invalidating map size after tab becomes visible
    setTimeout(() => {
      issMap.invalidateSize();
      updateISSLocation(true);
      setInterval(() => updateISSLocation(false), 5000);
    }, 400); // enough delay for tab display + DOM paint
  }, 100);
  setTimeout(() => {
  issMap.invalidateSize();
}, 500);

}

function getEVAStatus(kp) {
  if (kp < 5) return "🟢 Green";
  if (kp < 6) return "🟡 Yellow";
  return "🔴 Red";
}
async function renderEVAForecast() {
  const evaList = document.getElementById("eva-timeline");
  evaList.innerHTML = "";

  try {
    const res = await fetch("https://services.swpc.noaa.gov/json/planetary_k_index_forecast.json");
    const data = await res.json(); // returns array of 3-hour forecasts

    const now = new Date();
    for (let i = 0; i < 13; i++) {
      const hourAhead = new Date(now.getTime() + i * 60 * 60 * 1000);
      const hourStr = hourAhead.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      // Match with the closest forecasted 3-hour block
      const forecast = data.find(entry => {
        const forecastTime = new Date(entry.time_tag);
        return Math.abs(forecastTime - hourAhead) < 1.5 * 60 * 60 * 1000;
      });

      let kp = forecast?.kp_index || null;
      let status = "❓ Unknown";

      if (kp !== null) {
        if (kp < 5) status = "🟢 Green";
        else if (kp < 6) status = "🟡 Yellow";
        else status = "🔴 Red";
      }

      const li = document.createElement("li");
      li.textContent = `${hourStr} → ${status}${kp !== null ? ` (Kp: ${kp})` : ""}`;
      evaList.appendChild(li);
    }
  } catch (err) {
    console.error("EVA Forecast Error:", err);
    evaList.innerHTML = "<li>Failed to load EVA forecast.</li>";
  }
}

function updateTimezones() {
  const now = new Date();
  const zones = [
    { name: "UTC", tz: "UTC", emoji: "🌍" },
    { name: "CST (Chicago)", tz: "America/Chicago", emoji: "🇺🇸" },
    { name: "EST (New York)", tz: "America/New_York", emoji: "🇺🇸" },
    { name: "CET (Paris)", tz: "Europe/Paris", emoji: "🇪🇺" },
    { name: "IST (Delhi)", tz: "Asia/Kolkata", emoji: "🇮🇳" },
    { name: "JST (Tokyo)", tz: "Asia/Tokyo", emoji: "🇯🇵" },
  ];

  const list = document.getElementById("tz-times");
  if (!list) return;

  list.innerHTML = "";
  zones.forEach(zone => {
    const time = now.toLocaleString("en-US", {
      timeZone: zone.tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    const li = document.createElement("li");
    li.textContent = `${zone.emoji} ${zone.name}: ${time}`;
    list.appendChild(li);
  });
}




async function updateISSLocation(firstTime) {
  try {
    const res = await fetch("https://api.wheretheiss.at/v1/satellites/25544");
    const data = await res.json();
    const { latitude, longitude } = data;

    issMarker.setLatLng([latitude, longitude]);

    if (firstTime) {
      setTimeout(() => {
        issMap.setView([latitude, longitude], 3, { animate: false });
      }, 500); // allow time for tile cache to warm up
    } else {
      issMap.panTo([latitude, longitude], { animate: true });
    }

    document.getElementById("iss-coords").innerHTML =
      `<strong>🌍 Current Position:</strong> ${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`;

    const locRes = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`);
    const locData = await locRes.json();
    const region = locData.city || locData.locality || locData.principalSubdivision || locData.countryName || "Over Ocean";
    document.getElementById("iss-location-detail").innerHTML = `<strong>🌐 Nearest Region:</strong> ${region}`;
  } catch (err) {
    console.error("ISS location fetch failed", err);
    document.getElementById("iss-coords").textContent = "Failed to fetch ISS location.";
    document.getElementById("iss-location-detail").textContent = "";
  }
}
// ===== EXISTING TAB SWITCHING STILL WORKS =====
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-content").forEach((tab) => {
      tab.style.display = "none";
    });

    const id = btn.dataset.tab;
    document.getElementById(id).style.display = "block";

    if (id === "iss") initISSMap();
    if (id === "timeline") renderEVAForecast();
    if (id === "eva") fetchMLPrediction(); // ✅ correct and working
  });
});





window.onload = async () => {
  updateCSTTime();
  renderEVAForecast();
  updateTimezones();




  // Fetch all three data sources in parallel
  const [kpData, solarWindData, flareClass] = await Promise.all([
    fetch('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json')
      .then(res => res.json())
      .then(data => parseFloat(data[data.length - 1].kp_index))
      .catch(err => {
        console.error("Kp Index Error:", err);
        return 0;
      }),

    fetch('https://services.swpc.noaa.gov/products/solar-wind/plasma-1-day.json')
      .then(res => res.json())
      .then(data => {
        const headers = data[0];
        const last = data[data.length - 1];
        const speed = parseFloat(last[headers.indexOf("speed")]) || 0;
        const bz = parseFloat(last[headers.indexOf("bz_gsm")] || last[headers.indexOf("bz")]) || 0;
        return { speed, bz };
      })
      .catch(err => {
        console.error("Solar Wind Error:", err);
        return { speed: 0, bz: 0 };
      }),

    fetch(`https://api.nasa.gov/DONKI/FLR?startDate=${new Date().toISOString().split('T')[0]}&endDate=${new Date().toISOString().split('T')[0]}&api_key=1hYjRU6gsNXaL53riDtoSMAmqDNGB3aOsczE77nk`)
      .then(res => res.json())
      .then(flares => {
        if (!flares.length) return "None";
        const latest = flares[flares.length - 1];
        return latest.classType ? latest.classType.charAt(0) : "None";
      })
      .catch(err => {
        console.error("Flare Error:", err);
        return "None";
      })
  ]);

  // Evaluate EVA risk
  evaluateMissionAlert(kpData, solarWindData.speed, solarWindData.bz, flareClass);

  // Still run the rest of the dashboard normally
  initISSMap();
  fetchKpIndex();
  getSolarWind();
  generateTimeline();
    getLatestFlare();
getISSLocation();



  // Refresh every 5 minutes
  setInterval(() => {
    fetchKpIndex();
    getSolarWind();
    generateTimeline();
    updateCSTTime();
    getISSLocation();
    updateTimezones();

  }, 5 * 60 * 1000);


};
// ===== EXPLORE vs LEARN TOGGLE =====
const exploreTab = document.getElementById("explore-tab");
const learnTab = document.getElementById("learn-tab");
const exploreContainer = document.querySelector(".container");
const learnContainer = document.querySelector(".learn-container");

exploreTab.addEventListener("click", () => {
  exploreContainer.style.display = "block";
  learnContainer.style.display = "none";
  exploreTab.classList.add("active-toggle");
  learnTab.classList.remove("active-toggle");
});

learnTab.addEventListener("click", () => {
  exploreContainer.style.display = "none";
  learnContainer.style.display = "block";
  learnTab.classList.add("active-toggle");
  exploreTab.classList.remove("active-toggle");
});

// ===== LEARN TAB CONTENT SWITCHING =====
document.querySelectorAll(".learn-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".learn-content").forEach((section) => {
      section.style.display = "none";
    });
    const id = btn.dataset.learn;
    document.getElementById(id).style.display = "block";
  });
});