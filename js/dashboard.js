// ============================================================
// Dashboard - Real-time monitoring, charts, alerts, history
// ============================================================

// --- Configuration ---
const THRESHOLDS = {
    temperature: { value: 35, label: 'High Temperature' },
    humidity:    { value: 85, label: 'High Humidity' },
    aqi:         { value: 150, label: 'Unhealthy AQI' }
};

const MAX_REALTIME_POINTS = 20;

// --- State ---
let realtimeData = { labels: [], temperature: [], humidity: [], aqi: [] };
let lastHistoricalReadings = [];
let alertLog = [];
let realtimeCharts = {};
let historyCharts = {};

// --- Loading State ---
var firstDataReceived = false;
var connectionTimeout = null;

// --- Auto-Refresh Indicator State ---
var lastDataReceivedTime = null;

// --- Alert Sound State ---
var alertSoundEnabled = localStorage.getItem('alertSoundEnabled') === 'true';
var lastAlertSoundTime = 0;
var ALERT_SOUND_COOLDOWN = 30000; // 30 seconds between sounds
var sessionId = 'dash-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);

// ============================================================
// AQI Categories
// ============================================================
function getAqiCategory(aqi) {
    if (aqi <= 50)  return { text: 'Good',            className: 'aqi-good' };
    if (aqi <= 100) return { text: 'Moderate',         className: 'aqi-moderate' };
    if (aqi <= 150) return { text: 'Unhealthy (SG)',   className: 'aqi-usg' };
    if (aqi <= 200) return { text: 'Unhealthy',        className: 'aqi-unhealthy' };
    if (aqi <= 300) return { text: 'Very Unhealthy',   className: 'aqi-very-unhealthy' };
    return              { text: 'Hazardous',        className: 'aqi-hazardous' };
}

// ============================================================
// Live Clock
// ============================================================
function updateClock() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');
    document.getElementById('live-clock').textContent = h + ':' + m + ':' + s;
}

// ============================================================
// Auto-Refresh Indicator
// ============================================================

function onDataReceived() {
    lastDataReceivedTime = Date.now();

    // Pulse the refresh dot
    var dot = document.getElementById('refresh-dot');
    if (dot) {
        dot.classList.remove('active');
        // Force reflow to restart animation
        void dot.offsetWidth;
        dot.classList.add('active');
    }
}

function updateAgoTimer() {
    var agoEl = document.getElementById('last-updated-ago');
    var dot = document.getElementById('refresh-dot');
    if (!agoEl) return;

    if (!lastDataReceivedTime) {
        agoEl.textContent = '';
        return;
    }

    var seconds = Math.floor((Date.now() - lastDataReceivedTime) / 1000);

    if (seconds < 5) {
        agoEl.textContent = '(just now)';
    } else if (seconds < 60) {
        agoEl.textContent = '(' + seconds + 's ago)';
    } else {
        var minutes = Math.floor(seconds / 60);
        agoEl.textContent = '(' + minutes + 'm ' + (seconds % 60) + 's ago)';
    }

    // Fade dot back to muted if no data for over 15 seconds
    if (dot && seconds > 15) {
        dot.classList.remove('active');
    }
}

// ============================================================
// Connection Status
// ============================================================
function monitorConnection() {
    const connRef = db.ref('.info/connected');
    connRef.on('value', function(snap) {
        const el = document.getElementById('connection-status');
        if (snap.val() === true) {
            el.textContent = 'Connected';
            el.className = 'conn-badge conn-online';
        } else {
            el.textContent = 'Disconnected';
            el.className = 'conn-badge conn-offline';
        }
    });
}

// ============================================================
// Card Updates
// ============================================================
function updateCards(data) {
    // Clear skeleton loading on first data
    clearLoadingState();

    // Temperature
    document.getElementById('current-temperature').textContent = data.temperature;
    setCardState('temperature', data.temperature, THRESHOLDS.temperature.value);

    // Humidity
    document.getElementById('current-humidity').textContent = data.humidity;
    setCardState('humidity', data.humidity, THRESHOLDS.humidity.value);

    // AQI
    document.getElementById('current-aqi').textContent = data.aqi;
    const aqiCat = getAqiCategory(data.aqi);
    document.getElementById('aqi-category').textContent = aqiCat.text;
    document.getElementById('aqi-category').className = 'card-unit ' + aqiCat.className;
    setCardState('aqi', data.aqi, THRESHOLDS.aqi.value);

    // Last updated
    document.getElementById('last-updated-time').textContent = data.dateTime || new Date(data.timestamp).toLocaleString();
}

function setCardState(param, value, threshold) {
    const card = document.getElementById('card-' + param);
    const statusEl = document.getElementById('status-' + param);
    const ratio = value / threshold;

    let stateName, statusText;
    if (value >= threshold) {
        stateName = 'danger';
        statusText = 'ALERT: Exceeds threshold';
    } else if (ratio >= 0.85) {
        stateName = 'warning';
        statusText = 'Warning: Approaching threshold';
    } else {
        stateName = 'normal';
        statusText = 'Normal';
    }

    // Skip when state is unchanged so the cardReveal/dangerPulse animations
    // are not restarted on every Firebase tick.
    const cardClass = 'card-' + stateName;
    if (card.classList.contains(cardClass)) return;

    card.classList.remove('card-normal', 'card-warning', 'card-danger');
    card.classList.add(cardClass);

    statusEl.classList.remove('status-normal', 'status-warning', 'status-danger');
    statusEl.classList.add('status-' + stateName);
    statusEl.textContent = statusText;
}

// ============================================================
// Alert Sound & Visual Flash
// ============================================================

function emitBeep(level) {
    try {
        var ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (level === 'danger') {
            // Triple rapid beep at 900Hz
            [0, 0.25, 0.5].forEach(function(delay) {
                var osc = ctx.createOscillator();
                var gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.value = 900;
                osc.type = 'square';
                gain.gain.setValueAtTime(0.15, ctx.currentTime + delay);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.15);
                osc.start(ctx.currentTime + delay);
                osc.stop(ctx.currentTime + delay + 0.15);
            });
        } else {
            // Single beep at 700Hz
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.frequency.value = 700;
            osc.type = 'sine';
            gain.gain.setValueAtTime(0.12, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.2);
        }
        // Close context after sounds finish
        setTimeout(function() { ctx.close(); }, 1500);
    } catch (e) {
        console.warn('Alert sound not supported:', e);
    }
}

function playAlertSound(level, eventTimestamp) {
    if (!alertSoundEnabled) return;
    var now = Date.now();
    if (now - lastAlertSoundTime < ALERT_SOUND_COOLDOWN) return;

    if (!eventTimestamp) {
        // No event context — play directly
        lastAlertSoundTime = now;
        emitBeep(level);
        return;
    }

    // Cross-client dedup: a Firebase transaction at /alert_claim atomically
    // chooses a single winner per eventTimestamp, so multiple dashboards
    // (same machine or different devices) do not all beep for the same
    // reading. Falls open on network error so alerts are never silently missed.
    var claimRef = db.ref('alert_claim');
    claimRef.transaction(function(current) {
        if (current && current.timestamp === eventTimestamp && (Date.now() - current.claimedAt) < 2000) {
            return undefined; // already claimed by another client — abort
        }
        return { timestamp: eventTimestamp, claimedAt: Date.now(), sessionId: sessionId };
    }, function(error, committed) {
        if (error) {
            // Transaction failed (e.g., network); fail open.
            lastAlertSoundTime = Date.now();
            emitBeep(level);
            return;
        }
        if (committed) {
            lastAlertSoundTime = Date.now();
            emitBeep(level);
        }
        // else: another client won — this tab stays silent for this event
    });
}

function triggerAlertFlash() {
    var flash = document.getElementById('alert-flash');
    if (!flash) return;
    flash.classList.add('active');
    setTimeout(function() {
        flash.classList.remove('active');
    }, 600);
}

function toggleAlertSound() {
    alertSoundEnabled = !alertSoundEnabled;
    localStorage.setItem('alertSoundEnabled', alertSoundEnabled);
    updateMuteIcon();
}

function updateMuteIcon() {
    var icon = document.getElementById('mute-icon');
    if (icon) icon.textContent = alertSoundEnabled ? '\uD83D\uDD0A' : '\uD83D\uDD07';
    var btn = document.getElementById('btn-mute');
    if (btn) btn.title = alertSoundEnabled ? 'Mute alert sounds' : 'Unmute alert sounds';
}

// ============================================================
// Theme Toggle (Dark / Light)
// ============================================================

function toggleTheme() {
    var html = document.documentElement;
    var current = html.getAttribute('data-theme');
    if (current === 'light') {
        html.removeAttribute('data-theme');
        localStorage.setItem('theme', 'dark');
    } else {
        html.setAttribute('data-theme', 'light');
        localStorage.setItem('theme', 'light');
    }
    updateThemeIcon();
    updateChartTheme();
}

function updateThemeIcon() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    var icon = document.getElementById('theme-icon');
    if (icon) icon.innerHTML = isLight ? '&#9790;' : '&#9788;';
    var btn = document.getElementById('btn-theme');
    if (btn) btn.title = isLight ? 'Switch to dark theme' : 'Switch to light theme';
}

function updateChartTheme() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    Chart.defaults.color = isLight ? '#4a5568' : '#94a3b8';
    Chart.defaults.borderColor = isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.06)';
    Chart.defaults.plugins.tooltip.backgroundColor = isLight ? 'rgba(255, 255, 255, 0.95)' : 'rgba(17, 24, 39, 0.95)';
    Chart.defaults.plugins.tooltip.titleColor = isLight ? '#1a1a2e' : '#f0f4f8';
    Chart.defaults.plugins.tooltip.bodyColor = isLight ? '#4a5568' : '#94a3b8';
    Chart.defaults.plugins.tooltip.borderColor = isLight ? 'rgba(0, 0, 0, 0.1)' : 'rgba(255, 255, 255, 0.1)';
    Object.values(realtimeCharts).forEach(function(c) { c.update(); });
    Object.values(historyCharts).forEach(function(c) { c.update(); });
}

// ============================================================
// Alert Engine
// ============================================================
function checkAlerts(data) {
    const now = data.dateTime || new Date(data.timestamp).toLocaleString();
    let activeAlerts = [];

    if (data.temperature >= THRESHOLDS.temperature.value) {
        const entry = { time: now, param: 'Temperature', value: data.temperature + '°C', threshold: THRESHOLDS.temperature.value + '°C', severity: 'Danger' };
        alertLog.unshift(entry);
        activeAlerts.push(THRESHOLDS.temperature.label + ': ' + data.temperature + '°C');
    }
    if (data.humidity >= THRESHOLDS.humidity.value) {
        const entry = { time: now, param: 'Humidity', value: data.humidity + '%', threshold: THRESHOLDS.humidity.value + '%', severity: 'Danger' };
        alertLog.unshift(entry);
        activeAlerts.push(THRESHOLDS.humidity.label + ': ' + data.humidity + '%');
    }
    if (data.aqi >= THRESHOLDS.aqi.value) {
        const severity = data.aqi >= 200 ? 'Danger' : 'Warning';
        const entry = { time: now, param: 'AQI', value: String(data.aqi), threshold: String(THRESHOLDS.aqi.value), severity: severity };
        alertLog.unshift(entry);
        activeAlerts.push(THRESHOLDS.aqi.label + ': ' + data.aqi);
    }

    // Keep last 50 alerts
    if (alertLog.length > 50) alertLog.length = 50;

    // Update banner
    const banner = document.getElementById('alert-banner');
    if (activeAlerts.length > 0) {
        document.getElementById('alert-banner-text').textContent = activeAlerts.join(' | ');
        banner.classList.remove('hidden');

        // Determine highest severity level
        var hasDanger = data.temperature >= THRESHOLDS.temperature.value ||
                        data.humidity >= THRESHOLDS.humidity.value ||
                        data.aqi >= 200;

        // Play alert sound (respects cooldown, mute, and cross-tab dedup)
        playAlertSound(hasDanger ? 'danger' : 'warning', data.timestamp);

        // Screen flash for danger-level alerts only
        if (hasDanger) triggerAlertFlash();
    }

    // Update alert log table
    renderAlertLog();
}

function renderAlertLog() {
    const tbody = document.getElementById('alert-log-body');
    if (alertLog.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-msg">No alerts recorded yet.</td></tr>';
        return;
    }
    let html = '';
    // Show last 20 in table
    const show = alertLog.slice(0, 20);
    for (let i = 0; i < show.length; i++) {
        const a = show[i];
        const sevClass = a.severity === 'Danger' ? 'severity-danger' : 'severity-warning';
        html += '<tr>' +
            '<td>' + a.time + '</td>' +
            '<td>' + a.param + '</td>' +
            '<td>' + a.value + '</td>' +
            '<td>' + a.threshold + '</td>' +
            '<td class="' + sevClass + '">' + a.severity + '</td>' +
            '</tr>';
    }
    tbody.innerHTML = html;
}

// ============================================================
// Real-Time Charts (Chart.js)
// ============================================================
function createRealtimeCharts() {
    realtimeCharts.temperature = createLineChart('chart-temperature', 'Temperature (°C)', '#d32f2f', THRESHOLDS.temperature.value, 'Threshold (35°C)');
    realtimeCharts.humidity = createLineChart('chart-humidity', 'Humidity (%)', '#0288d1', THRESHOLDS.humidity.value, 'Threshold (85%)');
    realtimeCharts.aqi = createLineChart('chart-aqi', 'AQI', '#7b1fa2', THRESHOLDS.aqi.value, 'Threshold (150)');
}

function createLineChart(canvasId, label, color, thresholdValue, thresholdLabel) {
    const ctx = document.getElementById(canvasId).getContext('2d');
    return new Chart(ctx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [{
                label: label,
                data: [],
                borderColor: color,
                backgroundColor: color + '20',
                borderWidth: 2,
                pointRadius: 3,
                pointBackgroundColor: color,
                fill: true,
                tension: 0.3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: {
                    ticks: { maxTicksLimit: 6, font: { size: 10 } }
                },
                y: {
                    beginAtZero: false,
                    ticks: { font: { size: 11 } }
                }
            },
            plugins: {
                legend: { display: false },
                annotation: {
                    annotations: {
                        threshold: {
                            type: 'line',
                            yMin: thresholdValue,
                            yMax: thresholdValue,
                            borderColor: '#ff5252',
                            borderWidth: 2,
                            borderDash: [6, 4],
                            label: {
                                display: true,
                                content: thresholdLabel,
                                position: 'end',
                                backgroundColor: 'rgba(255,82,82,0.8)',
                                font: { size: 10 }
                            }
                        }
                    }
                }
            }
        }
    });
}

function updateRealtimeCharts(data) {
    const timeLabel = data.dateTime ? data.dateTime.split(' ')[1] : new Date(data.timestamp).toLocaleTimeString();

    realtimeData.labels.push(timeLabel);
    realtimeData.temperature.push(data.temperature);
    realtimeData.humidity.push(data.humidity);
    realtimeData.aqi.push(data.aqi);

    // Keep only last N points
    if (realtimeData.labels.length > MAX_REALTIME_POINTS) {
        realtimeData.labels.shift();
        realtimeData.temperature.shift();
        realtimeData.humidity.shift();
        realtimeData.aqi.shift();
    }

    // Update each chart
    updateChartData(realtimeCharts.temperature, realtimeData.labels, realtimeData.temperature);
    updateChartData(realtimeCharts.humidity, realtimeData.labels, realtimeData.humidity);
    updateChartData(realtimeCharts.aqi, realtimeData.labels, realtimeData.aqi);
}

function updateChartData(chart, labels, data) {
    chart.data.labels = labels.slice();
    chart.data.datasets[0].data = data.slice();
    chart.update('none'); // skip animation for performance
}

// ============================================================
// Firebase Real-Time Listener
// ============================================================

// Seed real-time charts with recent readings so all dashboard
// tabs start with the same data (fixes multi-tab desync issue)
function seedRealtimeCharts() {
    return db.ref('readings')
        .orderByChild('timestamp')
        .limitToLast(MAX_REALTIME_POINTS)
        .once('value')
        .then(function(snapshot) {
            var readings = [];
            snapshot.forEach(function(child) {
                readings.push(child.val());
            });
            // readings are in ascending order (oldest first) thanks to orderByChild
            readings.forEach(function(data) {
                var timeLabel = data.dateTime ? data.dateTime.split(' ')[1] : new Date(data.timestamp).toLocaleTimeString();
                realtimeData.labels.push(timeLabel);
                realtimeData.temperature.push(data.temperature);
                realtimeData.humidity.push(data.humidity);
                realtimeData.aqi.push(data.aqi);
            });

            // Update charts with seeded data
            if (readings.length > 0) {
                updateChartData(realtimeCharts.temperature, realtimeData.labels, realtimeData.temperature);
                updateChartData(realtimeCharts.humidity, realtimeData.labels, realtimeData.humidity);
                updateChartData(realtimeCharts.aqi, realtimeData.labels, realtimeData.aqi);

                // Update cards with the most recent reading
                var latest = readings[readings.length - 1];
                updateCards(latest);
                checkAlerts(latest);
            }
        })
        .catch(function(error) {
            console.error('Error seeding real-time charts:', error);
        });
}

function startRealtimeListener() {
    db.ref('current').on('value', function(snapshot) {
        const data = snapshot.val();
        if (!data) return;

        updateCards(data);
        updateRealtimeCharts(data);
        checkAlerts(data);
        onDataReceived();
    });
}

// ============================================================
// Historical Data
// ============================================================
function loadHistoricalData() {
    const startInput = document.getElementById('date-start').value;
    const endInput = document.getElementById('date-end').value;
    const statusEl = document.getElementById('history-status');

    if (!startInput || !endInput) {
        statusEl.textContent = 'Please select both start and end dates.';
        statusEl.classList.add('status-error');
        return;
    }

    // Run validation
    if (!validateDateInputs()) return;

    const startTs = new Date(startInput).getTime();
    const endTs = new Date(endInput + 'T23:59:59').getTime();

    statusEl.classList.remove('status-error');
    statusEl.innerHTML = '<span class="history-spinner"></span>Loading historical data...';

    db.ref('readings')
        .orderByChild('timestamp')
        .startAt(startTs)
        .endAt(endTs)
        .once('value')
        .then(function(snapshot) {
            const readings = [];
            snapshot.forEach(function(child) {
                readings.push(child.val());
            });

            if (readings.length === 0) {
                statusEl.textContent = 'No data found for the selected date range.';
                document.getElementById('history-charts-container').style.display = 'none';
                document.getElementById('summary-container').style.display = 'none';
                lastHistoricalReadings = [];
                document.getElementById('btn-export-csv').disabled = true;
                return;
            }

            lastHistoricalReadings = readings;
            document.getElementById('btn-export-csv').disabled = false;
            statusEl.textContent = 'Loaded ' + readings.length + ' readings.';
            renderHistoryCharts(readings);
            renderSummaryStats(readings);
        })
        .catch(function(error) {
            statusEl.textContent = 'Error loading data: ' + error.message;
            console.error('History load error:', error);
            lastHistoricalReadings = [];
            document.getElementById('btn-export-csv').disabled = true;
        });
}

// ---------- Time-bucket aggregation (used when readings.length > threshold) ----------
const HISTORY_AGGREGATE_THRESHOLD = 500;
const HISTORY_TARGET_BUCKETS = 200;
const BUCKET_LADDER_MS = [
    60 * 1000,             // 1 min
    5  * 60 * 1000,        // 5 min
    15 * 60 * 1000,        // 15 min
    60 * 60 * 1000,        // 1 hour
    6  * 60 * 60 * 1000,   // 6 hours
    24 * 60 * 60 * 1000    // 1 day
];

function pickBucketMs(rangeMs) {
    for (var i = 0; i < BUCKET_LADDER_MS.length; i++) {
        if (rangeMs / BUCKET_LADDER_MS[i] <= HISTORY_TARGET_BUCKETS) return BUCKET_LADDER_MS[i];
    }
    return BUCKET_LADDER_MS[BUCKET_LADDER_MS.length - 1];
}

function bucketLabelText(bucketMs) {
    if (bucketMs < 60 * 60 * 1000)        return (bucketMs / (60 * 1000)) + '-minute';
    if (bucketMs < 24 * 60 * 60 * 1000)   return (bucketMs / (60 * 60 * 1000)) + '-hour';
    return (bucketMs / (24 * 60 * 60 * 1000)) + '-day';
}

function aggregateReadings(readings, bucketMs) {
    var buckets = new Map();
    readings.forEach(function (r) {
        var key = Math.floor(r.timestamp / bucketMs) * bucketMs;
        if (!buckets.has(key)) buckets.set(key, { ts: key, t: [], h: [], a: [] });
        var b = buckets.get(key);
        b.t.push(r.temperature); b.h.push(r.humidity); b.a.push(r.aqi);
    });
    function summarize(arr) {
        var sum = 0;
        for (var i = 0; i < arr.length; i++) sum += arr[i];
        return { min: Math.min.apply(null, arr), max: Math.max.apply(null, arr), avg: sum / arr.length };
    }
    return Array.from(buckets.values())
        .sort(function (x, y) { return x.ts - y.ts; })
        .map(function (b) {
            return { timestamp: b.ts, temperature: summarize(b.t), humidity: summarize(b.h), aqi: summarize(b.a) };
        });
}

function formatBucketLabel(ts, rangeMs) {
    var d = new Date(ts);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var hhmm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (rangeMs <= 24 * 60 * 60 * 1000)        return hhmm;
    if (rangeMs <= 7  * 24 * 60 * 60 * 1000)   return d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + hhmm;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function renderHistoryCharts(readings) {
    const container = document.getElementById('history-charts-container');
    container.style.display = 'grid';

    var rangeMs = readings[readings.length - 1].timestamp - readings[0].timestamp;
    var isAggregated = readings.length > HISTORY_AGGREGATE_THRESHOLD;
    var buckets;

    if (isAggregated) {
        var bucketMs = pickBucketMs(rangeMs);
        buckets = aggregateReadings(readings, bucketMs);
        document.getElementById('history-status').textContent =
            'Loaded ' + readings.length + ' readings; aggregated into ' +
            buckets.length + ' ' + bucketLabelText(bucketMs) + ' buckets.';
    } else {
        buckets = readings.map(function (r) {
            return {
                timestamp: r.timestamp,
                temperature: { min: r.temperature, max: r.temperature, avg: r.temperature },
                humidity:    { min: r.humidity,    max: r.humidity,    avg: r.humidity },
                aqi:         { min: r.aqi,         max: r.aqi,         avg: r.aqi }
            };
        });
    }

    var labels = buckets.map(function (b) { return formatBucketLabel(b.timestamp, rangeMs); });

    // Destroy old charts if they exist
    if (historyCharts.temperature) historyCharts.temperature.destroy();
    if (historyCharts.humidity)    historyCharts.humidity.destroy();
    if (historyCharts.aqi)         historyCharts.aqi.destroy();

    historyCharts.temperature = createHistoryChart('chart-history-temperature', 'Temperature (°C)', '#d32f2f', labels, buckets.map(function (b) { return b.temperature; }), THRESHOLDS.temperature.value, isAggregated);
    historyCharts.humidity    = createHistoryChart('chart-history-humidity',    'Humidity (%)',     '#0288d1', labels, buckets.map(function (b) { return b.humidity;    }), THRESHOLDS.humidity.value,    isAggregated);
    historyCharts.aqi         = createHistoryChart('chart-history-aqi',         'AQI',              '#7b1fa2', labels, buckets.map(function (b) { return b.aqi;         }), THRESHOLDS.aqi.value,         isAggregated);
}

function createHistoryChart(canvasId, label, color, labels, bucketData, thresholdValue, isAggregated) {
    const ctx = document.getElementById(canvasId).getContext('2d');
    var avgs = bucketData.map(function (b) { return b.avg; });
    var datasets;

    if (isAggregated) {
        var maxs = bucketData.map(function (b) { return b.max; });
        var mins = bucketData.map(function (b) { return b.min; });
        // Order matters: max first (filled '+1' down to mins) creates the band.
        datasets = [
            { label: 'Max',  data: maxs, borderColor: 'transparent', backgroundColor: color + '22', pointRadius: 0, fill: '+1' },
            { label: 'Min',  data: mins, borderColor: 'transparent', backgroundColor: 'transparent', pointRadius: 0, fill: false },
            { label: label, data: avgs, borderColor: color, backgroundColor: 'transparent', borderWidth: 1.8, pointRadius: 0, fill: false, tension: 0.2 }
        ];
    } else {
        datasets = [
            { label: label, data: avgs, borderColor: color, backgroundColor: color + '15', borderWidth: 1.5, pointRadius: 0, fill: true, tension: 0.2 }
        ];
    }

    return new Chart(ctx, {
        type: 'line',
        data: { labels: labels, datasets: datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: { ticks: { maxTicksLimit: 8, font: { size: 10 } } },
                y: { beginAtZero: false, ticks: { font: { size: 11 } } }
            },
            plugins: {
                legend: { display: false },
                annotation: {
                    annotations: {
                        threshold: {
                            type: 'line',
                            yMin: thresholdValue,
                            yMax: thresholdValue,
                            borderColor: '#ff5252',
                            borderWidth: 1.5,
                            borderDash: [6, 4]
                        }
                    }
                }
            }
        }
    });
}

function renderSummaryStats(readings) {
    document.getElementById('summary-container').style.display = 'block';

    const temps = readings.map(function(r) { return r.temperature; });
    const hums = readings.map(function(r) { return r.humidity; });
    const aqis = readings.map(function(r) { return r.aqi; });

    fillStats('temp', temps, THRESHOLDS.temperature.value);
    fillStats('hum', hums, THRESHOLDS.humidity.value);
    fillStats('aqi', aqis, THRESHOLDS.aqi.value);
}

function fillStats(prefix, values, threshold) {
    const min = Math.min.apply(null, values);
    const max = Math.max.apply(null, values);
    const avg = values.reduce(function(a, b) { return a + b; }, 0) / values.length;
    const alertCount = values.filter(function(v) { return v >= threshold; }).length;

    document.getElementById('stat-' + prefix + '-min').textContent = min.toFixed(1);
    document.getElementById('stat-' + prefix + '-max').textContent = max.toFixed(1);
    document.getElementById('stat-' + prefix + '-avg').textContent = avg.toFixed(1);
    document.getElementById('stat-' + prefix + '-count').textContent = values.length;
    document.getElementById('stat-' + prefix + '-alerts').textContent = alertCount;
}

// ============================================================
// CSV Export
// ============================================================
function exportCSV() {
    if (lastHistoricalReadings.length === 0) return;
    var csv = 'DateTime,Temperature (°C),Humidity (%),AQI\n';
    lastHistoricalReadings.forEach(function(r) {
        var dt = r.dateTime || new Date(r.timestamp).toLocaleString();
        csv += dt + ',' + r.temperature + ',' + r.humidity + ',' + r.aqi + '\n';
    });
    var blob = new Blob([csv], { type: 'text/csv' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    var start = document.getElementById('date-start').value;
    var end = document.getElementById('date-end').value;
    a.download = 'weather_data_' + start + '_to_' + end + '.csv';
    a.click();
    URL.revokeObjectURL(url);
}

// ============================================================
// Initialize
// ============================================================
document.addEventListener('DOMContentLoaded', function() {
    // Live clock
    updateClock();
    setInterval(updateClock, 1000);

    // Auto-refresh ago timer (updates every second)
    setInterval(updateAgoTimer, 1000);

    // Show skeleton loading state on cards
    initLoadingState();

    // Firebase connection monitor
    monitorConnection();

    // Create real-time charts, seed with recent data, then start live listener
    createRealtimeCharts();
    seedRealtimeCharts().then(function() {
        startRealtimeListener();
    });

    // Start connection timeout (show warning if no data after 15s)
    connectionTimeout = setTimeout(showConnectionError, 15000);

    // Historical data controls
    document.getElementById('btn-load-history').addEventListener('click', loadHistoricalData);
    document.getElementById('btn-export-csv').addEventListener('click', exportCSV);

    // Date input validation (live)
    document.getElementById('date-start').addEventListener('change', validateDateInputs);
    document.getElementById('date-end').addEventListener('change', validateDateInputs);

    // Set default date range (last 7 days) and enforce max date
    const today = new Date();
    const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
    const todayStr = formatDateInput(today);
    document.getElementById('date-end').value = todayStr;
    document.getElementById('date-start').value = formatDateInput(weekAgo);
    document.getElementById('date-end').max = todayStr;
    document.getElementById('date-start').max = todayStr;

    // Alert banner dismiss
    document.getElementById('alert-dismiss').addEventListener('click', function() {
        document.getElementById('alert-banner').classList.add('hidden');
    });

    // Mute toggle button
    document.getElementById('btn-mute').addEventListener('click', toggleAlertSound);
    updateMuteIcon();

    // Theme toggle button
    document.getElementById('btn-theme').addEventListener('click', toggleTheme);
    updateThemeIcon();
});

// ============================================================
// Loading State
// ============================================================
function initLoadingState() {
    ['card-temperature', 'card-humidity', 'card-aqi'].forEach(function(id) {
        document.getElementById(id).classList.add('card-loading');
    });
}

function clearLoadingState() {
    if (firstDataReceived) return;
    firstDataReceived = true;
    ['card-temperature', 'card-humidity', 'card-aqi'].forEach(function(id) {
        document.getElementById(id).classList.remove('card-loading');
    });
    // Clear connection timeout since data arrived
    if (connectionTimeout) {
        clearTimeout(connectionTimeout);
        connectionTimeout = null;
    }
    // Hide any connection error message
    var errMsg = document.getElementById('conn-error-msg');
    if (errMsg) errMsg.classList.remove('visible');
}

function showConnectionError() {
    if (firstDataReceived) return;
    var errMsg = document.getElementById('conn-error-msg');
    if (errMsg) errMsg.classList.add('visible');
}

// ============================================================
// Date Input Validation
// ============================================================
function validateDateInputs() {
    var startEl = document.getElementById('date-start');
    var endEl = document.getElementById('date-end');
    var statusEl = document.getElementById('history-status');
    var loadBtn = document.getElementById('btn-load-history');
    var startVal = startEl.value;
    var endVal = endEl.value;

    // Clear previous error styling
    startEl.classList.remove('input-error');
    endEl.classList.remove('input-error');
    statusEl.classList.remove('status-error');

    if (!startVal || !endVal) {
        loadBtn.disabled = false;
        statusEl.textContent = '';
        return true;
    }

    var startTs = new Date(startVal).getTime();
    var endTs = new Date(endVal).getTime();
    var todayTs = new Date(formatDateInput(new Date()) + 'T23:59:59').getTime();

    // Check future dates
    if (startTs > todayTs) {
        startEl.classList.add('input-error');
        statusEl.textContent = 'Start date cannot be in the future.';
        statusEl.classList.add('status-error');
        loadBtn.disabled = true;
        return false;
    }
    if (endTs > todayTs + 86400000) {
        endEl.classList.add('input-error');
        statusEl.textContent = 'End date cannot be in the future.';
        statusEl.classList.add('status-error');
        loadBtn.disabled = true;
        return false;
    }

    // Check start > end
    if (startTs > endTs) {
        startEl.classList.add('input-error');
        endEl.classList.add('input-error');
        statusEl.textContent = 'Start date must be before or equal to end date.';
        statusEl.classList.add('status-error');
        loadBtn.disabled = true;
        return false;
    }

    loadBtn.disabled = false;
    statusEl.textContent = '';
    return true;
}

function formatDateInput(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
}
