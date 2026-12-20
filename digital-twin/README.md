# MistSafe AI · 3D Digital Twin

Source for `public/digital-twin.html`, a standalone three.js twin of the MistSafe rig (120 × 70 × 110 cm).
It is shown in the dashboard's **Digital Twin** tab and can also be opened on its own.

Modes: Physical System · Water Flow (9-step operating sequence) · Optical-AI (sample run, 4 contaminants) · Dashboard & Faults (ESP32 `safety_control()` interlock).

Automatic reports: the twin logs every event and creates a bilingual (EN + AR) PDF report when a fault starts or clears, a reading leaves its safe range (temperature ≥ 35 °C, turbidity > 5 NTU, pH outside 6.5–8.5) or returns, a sample analysis finishes, a sample is lab-verified, or on demand. Reports appear in the **Reports** panel; the *Auto-download PDF* switch saves each one as it is created. PDFs are generated in the browser (`src/report.js`), with no server needed.

URL options: `?mode=physical|flow|optical|dash`, `?lang=ar`, `?embed=1` (hides logo and language button when framed).

All readings, AI scores and closure times are simulated for demonstration.

## Rebuild

```bash
cd digital-twin
npm install
npm run build   # writes ../public/digital-twin.html (three.js is inlined; works offline)
```

Edit `src/data.js` for text (EN/AR), parts and fault lists, `src/main.js` for the 3D model and logic, and `template.html` for layout and styles.
