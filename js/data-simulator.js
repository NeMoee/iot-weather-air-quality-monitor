// ============================================================
// Data Simulator - Generates dummy environmental sensor data
// and pushes to Firebase Realtime Database
// ============================================================

// Worker-driven tick (replaces main-thread setInterval to avoid
// background-tab throttling). Truthy while the simulator is running.
let simulationWorker = null;
let simulationWorkerUrl = null;
let previousAqi = 65;
let pushCount = 0;

// Worker source inlined as a string so we can spawn it via a Blob URL.
// External Worker scripts are blocked under file:// origin (origin 'null'),
// but blob: URLs are same-origin with their creator and work everywhere.
const SIMULATOR_WORKER_SOURCE = `
let tickInterval = null;
self.onmessage = function (e) {
    const msg = e.data || {};
    if (msg.action === 'start') {
        if (tickInterval) clearInterval(tickInterval);
        tickInterval = setInterval(function () { self.postMessage('tick'); }, msg.intervalMs);
    } else if (msg.action === 'stop') {
        if (tickInterval) clearInterval(tickInterval);
        tickInterval = null;
    }
};
`;

// --- Fix 1: Firebase-based lock to prevent multiple simulator instances ---
var sessionId = 'sim_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
var lockRef = db.ref('simulator/lock');
var isLockOwner = false;

// --- Fix 2: Navigation protection handlers ---
var navInterceptHandler = null;
var beforeUnloadHandler = null;

// Generate realistic temperature based on time of day
function generateTemperature() {
    const hour = new Date().getHours();
    // Sinusoidal variation: peaks at 14:00 (2 PM), lowest at 05:00 (5 AM)
    const timeVariation = 5 * Math.sin(((hour - 5) / 24) * 2 * Math.PI);
    const noise = (Math.random() - 0.5) * 3; // +/- 1.5
    const base = 28; // Tropical base (Sarawak climate)
    let temp = base + timeVariation + noise;
    temp = Math.max(22, Math.min(42, temp)); // Clamp 22-42
    return parseFloat(temp.toFixed(1));
}

// Generate humidity (inversely correlated with temperature)
function generateHumidity(temperature) {
    const base = 75;
    // Higher temp = lower humidity
    const tempEffect = -(temperature - 28) * 1.5;
    const noise = (Math.random() - 0.5) * 10; // +/- 5
    let humidity = base + tempEffect + noise;
    humidity = Math.max(40, Math.min(99, humidity)); // Clamp 40-99
    return parseFloat(humidity.toFixed(1));
}

// Generate AQI using random walk with occasional spikes
function generateAqi() {
    const step = (Math.random() - 0.5) * 30; // +/- 15
    let aqi = previousAqi + step;

    // 5% chance of a spike to unhealthy levels
    if (Math.random() < 0.05) {
        aqi = 150 + Math.random() * 100; // Spike to 150-250
    }

    aqi = Math.max(10, Math.min(350, aqi)); // Clamp 10-350
    aqi = Math.round(aqi);
    previousAqi = aqi;
    return aqi;
}

// Format current date/time as string
function formatDateTime(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const h = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    const s = String(date.getSeconds()).padStart(2, '0');
    return `${y}-${m}-${d} ${h}:${min}:${s}`;
}

// Generate and push data to Firebase
function generateAndPush() {
    const temperature = generateTemperature();
    const humidity = generateHumidity(temperature);
    const aqi = generateAqi();
    const now = new Date();

    const data = {
        temperature: temperature,
        humidity: humidity,
        aqi: aqi,
        timestamp: now.getTime(),
        dateTime: formatDateTime(now)
    };

    // Write to /current (overwrite with latest)
    db.ref('current').set(data)
        .then(() => {
            // Also append to /readings (historical log)
            return db.ref('readings').push(data);
        })
        .then(() => {
            pushCount++;
            updateSimulatorUI(data);
            addToLog(data);
        })
        .catch((error) => {
            console.error("Error pushing data:", error);
            setStatus("Error: " + error.message, "error");
        });
}

// Update the simulator page UI with current values
function updateSimulatorUI(data) {
    document.getElementById('sim-temperature').textContent = data.temperature + '\u00B0C';
    document.getElementById('sim-humidity').textContent = data.humidity + '%';
    document.getElementById('sim-aqi').textContent = data.aqi;
    document.getElementById('sim-timestamp').textContent = data.dateTime;
    document.getElementById('sim-count').textContent = pushCount;
}

// Add entry to the push log
function addToLog(data) {
    const logContainer = document.getElementById('push-log');
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.innerHTML = `<span class="log-time">${data.dateTime}</span> \u2014
        Temp: <strong>${data.temperature}\u00B0C</strong> |
        Humidity: <strong>${data.humidity}%</strong> |
        AQI: <strong>${data.aqi}</strong>`;
    logContainer.insertBefore(entry, logContainer.firstChild);

    // Keep only last 10 entries
    while (logContainer.children.length > 10) {
        logContainer.removeChild(logContainer.lastChild);
    }
}

// Set status display
function setStatus(message, type) {
    const statusEl = document.getElementById('sim-status');
    statusEl.textContent = message;
    statusEl.className = 'status status-' + (type || 'info');
}

// ============================================================
// Fix 1: Firebase Lock — acquire / release
// ============================================================

function acquireLock(intervalMs) {
    // Set onDisconnect FIRST to guarantee cleanup on crash/tab close
    lockRef.onDisconnect().remove()
        .then(function () {
            return lockRef.transaction(function (currentLock) {
                if (currentLock === null) {
                    // Lock is free — claim it
                    return { sessionId: sessionId, timestamp: Date.now() };
                }
                if (currentLock.sessionId === sessionId) {
                    // We already own it (shouldn't happen, but safe)
                    return currentLock;
                }
                // Lock held by another session — abort
                return undefined;
            });
        })
        .then(function (result) {
            if (result.committed) {
                isLockOwner = true;
                doStart(intervalMs);
            } else {
                // Lock held by another tab
                setStatus("Blocked", "error");
                document.getElementById('btn-start').disabled = false;
                var lockStatusEl = document.getElementById('lock-status');
                lockStatusEl.textContent = 'Another simulator is already running in another tab.';
                lockStatusEl.className = 'lock-status lock-status-warn';
            }
        })
        .catch(function (error) {
            console.error("Lock acquisition error:", error);
            setStatus("Error: " + error.message, "error");
            document.getElementById('btn-start').disabled = false;
        });
}

function releaseLock() {
    if (isLockOwner) {
        lockRef.onDisconnect().cancel();
        lockRef.remove();
        isLockOwner = false;
    }
}

// The actual start logic (called after lock acquired)
function doStart(intervalMs) {
    setStatus("Running", "running");
    document.getElementById('btn-start').disabled = true;
    document.getElementById('btn-stop').disabled = false;

    // Clear lock warning if any
    var lockStatusEl = document.getElementById('lock-status');
    lockStatusEl.textContent = '';
    lockStatusEl.className = 'lock-status';

    // Push immediately, then let the worker drive subsequent ticks.
    // Using a Web Worker avoids background-tab timer throttling that
    // would otherwise cap the push rate to ~1/minute when the simulator
    // tab is not in the foreground.
    generateAndPush();
    const workerBlob = new Blob([SIMULATOR_WORKER_SOURCE], { type: 'application/javascript' });
    simulationWorkerUrl = URL.createObjectURL(workerBlob);
    simulationWorker = new Worker(simulationWorkerUrl);
    simulationWorker.onmessage = function () { generateAndPush(); };
    simulationWorker.postMessage({ action: 'start', intervalMs: intervalMs });

    // Enable navigation protection
    enableNavProtection();
}

// Start simulation — acquires lock first
function startSimulation() {
    const intervalMs = parseInt(document.getElementById('interval-select').value);
    if (simulationWorker) return;

    // Disable button immediately to prevent double-click
    document.getElementById('btn-start').disabled = true;
    setStatus("Acquiring lock...", "running");

    acquireLock(intervalMs);
}

// Stop simulation
function stopSimulation() {
    if (simulationWorker) {
        simulationWorker.postMessage({ action: 'stop' });
        simulationWorker.terminate();
        simulationWorker = null;
    }
    if (simulationWorkerUrl) {
        URL.revokeObjectURL(simulationWorkerUrl);
        simulationWorkerUrl = null;
    }
    setStatus("Stopped", "stopped");
    document.getElementById('btn-start').disabled = false;
    document.getElementById('btn-stop').disabled = true;

    // Release the Firebase lock
    releaseLock();

    // Disable navigation protection
    disableNavProtection();
}

// ============================================================
// Fix 2: Smart Navigation Protection
// ============================================================

function enableNavProtection() {
    var navLinks = document.querySelectorAll('.nav__link:not(.nav__link--active)');

    navInterceptHandler = function (e) {
        e.preventDefault();
        window.open(e.currentTarget.href, '_blank');
    };

    navLinks.forEach(function (link) {
        link.addEventListener('click', navInterceptHandler);
    });

    // Show notice
    var notice = document.getElementById('nav-sim-notice');
    if (notice) notice.classList.remove('hidden');

    // Warn on page close/refresh
    beforeUnloadHandler = function (e) {
        e.preventDefault();
        e.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnloadHandler);
}

function disableNavProtection() {
    if (navInterceptHandler) {
        var navLinks = document.querySelectorAll('.nav__link:not(.nav__link--active)');
        navLinks.forEach(function (link) {
            link.removeEventListener('click', navInterceptHandler);
        });
        navInterceptHandler = null;
    }

    // Hide notice
    var notice = document.getElementById('nav-sim-notice');
    if (notice) notice.classList.add('hidden');

    // Remove beforeunload warning
    if (beforeUnloadHandler) {
        window.removeEventListener('beforeunload', beforeUnloadHandler);
        beforeUnloadHandler = null;
    }
}

// ============================================================
// Fix 3: Clear All Data with confirmation & feedback
// ============================================================

function clearAllData() {
    if (!confirm('Are you sure you want to clear ALL data?\nThis will delete all readings and the current sensor display.')) return;

    // Stop simulator if running
    if (simulationWorker) stopSimulation();

    Promise.all([
        db.ref('current').remove(),
        db.ref('readings').remove()
    ])
        .then(function () {
            showCleanupStatus('All data cleared successfully.', 'success');
            resetSimulatorDisplay();
        })
        .catch(function (error) {
            showCleanupStatus('Error clearing data: ' + error.message, 'error');
        });
}

function showCleanupStatus(message, type) {
    var el = document.getElementById('cleanup-status');
    el.textContent = message;
    el.className = 'cleanup-status cleanup-' + type;
    // Auto-hide after 4 seconds
    setTimeout(function () {
        el.textContent = '';
        el.className = 'cleanup-status';
    }, 4000);
}

function resetSimulatorDisplay() {
    document.getElementById('sim-temperature').textContent = '--';
    document.getElementById('sim-humidity').textContent = '--';
    document.getElementById('sim-aqi').textContent = '--';
    document.getElementById('sim-timestamp').textContent = '--';
    document.getElementById('sim-count').textContent = '0';
    pushCount = 0;
    previousAqi = 65;

    // Reset push log
    var logContainer = document.getElementById('push-log');
    logContainer.innerHTML = '<div class="log-entry" style="color:#888;">No data pushed yet. Click "Start Simulation" to begin.</div>';
}

// ============================================================
// Initialize on page load
// ============================================================

document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('btn-start').addEventListener('click', startSimulation);
    document.getElementById('btn-stop').addEventListener('click', stopSimulation);
    document.getElementById('btn-cleanup').addEventListener('click', clearAllData);
    setStatus("Ready", "stopped");

    // Listen for lock changes from other tabs
    lockRef.on('value', function (snap) {
        var lockData = snap.val();
        var lockStatusEl = document.getElementById('lock-status');
        var cleanupBtn = document.getElementById('btn-cleanup');

        if (lockData && lockData.sessionId !== sessionId) {
            // Another tab owns the lock
            if (!simulationWorker) {
                document.getElementById('btn-start').disabled = true;
            }
            cleanupBtn.disabled = true;
            lockStatusEl.textContent = 'Another simulator is already running in another tab.';
            lockStatusEl.className = 'lock-status lock-status-warn';
        } else if (!lockData && !simulationWorker) {
            // Lock released — re-enable start and cleanup
            document.getElementById('btn-start').disabled = false;
            cleanupBtn.disabled = false;
            lockStatusEl.textContent = '';
            lockStatusEl.className = 'lock-status';
        } else if (lockData && lockData.sessionId === sessionId) {
            // This tab owns the lock — keep cleanup enabled
            cleanupBtn.disabled = false;
        }
    });
});
