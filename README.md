# IoT-Based Weather and Air Quality Monitoring Station

A web-based monitoring system that uses **simulated sensor data** instead of physical hardware. It covers the full IoT workflow: data generation, cloud storage, a real-time dashboard, and threshold alerts.

Built as my Final Year Project for Software Engineering (Honours) at Universiti Malaysia Sarawak (UNIMAS).

**Live demo:** https://weather-and-air-quality-4e90f.web.app/

![Dashboard](docs/screenshots/dashboard.jpeg)

## Why this project

Most IoT monitoring systems need physical sensors and microcontrollers. These cost money, need calibration, and drift over time, which makes them hard to work with. This project replaces only the sensor layer with a software simulator. Everything after it (cloud database, live sync, dashboard, alerts) is a real IoT pipeline, so a physical sensor can be added later without changing the rest.

## Features

- **Simulator** that generates temperature, humidity and AQI readings
  - Temperature: sinusoidal daily cycle plus noise
  - Humidity: linear function of temperature plus noise
  - AQI: bounded random walk with occasional spike events (models haze)
  - Calibrated to Sarawak's tropical climate
- **Real-time dashboard** with reading cards and live charts (20-point sliding window)
- **Threshold alerts** with a banner, card colour change, audio cue and alert log
- **Historical queries** for up to 7 days, with adaptive aggregation for long ranges
- **CSV export** and light/dark theme
- **Web Worker timer** so the simulator keeps running when its tab is in the background
- **Single-writer lock and data retention** to keep the database clean

## Pages

| Page | File | Purpose |
|------|------|---------|
| Landing | `landing.html` | Project entry point and overview |
| Dashboard | `index.html` | Live readings, charts, alerts, history, CSV export |
| Simulator | `simulate.html` | Generates and pushes simulated data |

## Architecture

```
simulate.html  -->  Firebase Realtime Database  -->  index.html
(data generation)   /current  (latest reading)       (charts, alerts, history)
                    /readings (append-only log)
```

## Tech stack

- Plain HTML, CSS and JavaScript (no framework, no build step)
- Firebase Realtime Database and Firebase Hosting
- Chart.js 4.5.1 with the annotation plugin
- Libraries load from a CDN, so there is nothing to install

## Run it locally

1. Clone the repo.
2. Put your own Firebase web config in `js/firebase-config.js` (the repo ships with the config for the demo project).
3. Open `landing.html` in a browser, or serve the folder with any static server.
4. Open the **Simulator** and click *Start Simulation*.
5. Open the **Dashboard** to watch readings, charts and alerts update live.

Or skip setup and use the live demo above: start the simulator in one tab and open the dashboard in another.

## Project structure

```
├── landing.html            Landing page
├── index.html              Monitoring dashboard
├── simulate.html           Data simulator
├── firebase.json           Firebase Hosting config
├── .firebaserc             Firebase project pin
├── database.rules.json     Realtime Database rules and index
├── css/style.css           Styles
├── img/                    Images
├── js/
│   ├── firebase-config.js  Firebase configuration
│   ├── data-simulator.js   Data generation and push logic
│   └── dashboard.js        Charts, alerts, history, export
└── docs/                   Installation guide, user manual, screenshots
```

## Deployment

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only hosting     # static site
firebase deploy --only database    # database rules
```

## Results

- 24 of 24 manual functional tests passed, within the timing targets
- Usability score of 92.64/100 from 18 respondents (adapted SUS questionnaire)
- Consistent behaviour on Chrome, Edge and Firefox

## Limitations

- The usability questionnaire used only positively phrased items and a convenience sample, so the score shows no major usability problems rather than acting as a benchmark.
- Concurrency (100 connections) and cross-client sync time were not load tested. They rely on Firebase's documented behaviour.
- The simulation models are calibrated to plausible ranges, not fitted to real weather station data.
- Database rules are open for this single-user prototype. A production version would add Firebase Authentication and scoped rules.

## Security note

The Firebase web API key in `js/firebase-config.js` is not a secret. Every Firebase web app exposes it in the client, and it only identifies the project. Access is controlled by the database rules. No passwords or service-account credentials are included.

## Future work

- Replace the simulator with real sensor input (for example an ESP32 publishing to the same endpoints)
- Forecasting models (for example LSTM) on the stored history
- Authentication, scoped database rules, and email or push alerts

## Author

**Arif Rafif bin Ramlan**
Software Engineering graduate, Universiti Malaysia Sarawak (UNIMAS)
[www.linkedin.com/in/arif-rafif-77bb76263] | 86305@siswa.unimas.my
