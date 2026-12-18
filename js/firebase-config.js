// ============================================================
// Firebase Configuration
// ============================================================
// INSTRUCTIONS:
// 1. Go to https://console.firebase.google.com/
// 2. Create a new project (or use an existing one)
// 3. Go to Project Settings > General > Your Apps > Web App
// 4. Copy the firebaseConfig values and replace the placeholders below
// 5. Enable Realtime Database:
//    - Go to Build > Realtime Database > Create Database
//    - Choose a region (e.g., Singapore for Malaysia)
//    - Start in Test Mode (or set rules below)
// 6. Set Database Rules (in Firebase Console > Realtime Database > Rules):
//    {
//      "rules": {
//        "current": {
//          ".read": true,
//          ".write": true
//        },
//        "readings": {
//          ".read": true,
//          ".write": true,
//          ".indexOn": ["timestamp"]
//        },
//        "simulator": {
//          ".read": true,
//          ".write": true
//        }
//      }
//    }
// ============================================================
// SECURITY NOTE:
// The apiKey below is a Firebase *web* API key. Unlike a server key, it is
// NOT a secret — every Firebase web app ships it in the client, and it only
// identifies the project to Google's APIs. Database security is enforced by
// the Realtime Database rules (see database.rules.json), not by hiding this
// key. Hiding it would add no protection. No passwords or service-account
// credentials are stored in this project.
// ============================================================

const firebaseConfig = {
    apiKey: "AIzaSyA-9rDaXrk3BG-ZqAYXwLAGDAmkEOtoUco",
    authDomain: "weather-and-air-quality-4e90f.firebaseapp.com",
    databaseURL: "https://weather-and-air-quality-4e90f-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "weather-and-air-quality-4e90f",
    storageBucket: "weather-and-air-quality-4e90f.firebasestorage.app",
    messagingSenderId: "799974702596",
    appId: "1:799974702596:web:8a61593811b1d109257f51"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);

// Database reference
const db = firebase.database();

console.log("Firebase initialized successfully.");
