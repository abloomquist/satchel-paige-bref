Baseball-Reference — Satchel Paige (Static Bundle)
==================================================

Quick start (local web server):
  1. Unzip this folder.
  2. Open a terminal inside the unzipped folder and run:
       python -m http.server 8000
  3. Open http://localhost:8000 in your browser.

Adding full Seasons 1-67 from your local scraper:
  - Option A (Hosted/Server): Drop your generated `index.json` into `data/index.json`
    and your `sXX.json` files into `data/seasons/`, then refresh the page.
  - Option B (Zero server / Instant load): Open `index.html`, click `Load data/`
    in the top utility bar or footer, and select your local `data/` folder
    (or select `index.json` + all `sXX.json` files).
