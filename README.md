# Olist Intelligence

Olist Intelligence is an undergraduate project for studying order cancellations in e-commerce.

- **Order Cancellation Prediction** uses the trained machine learning model to estimate the cancellation probability for one order.
- **Prediction History** stores and retrieves previous predictions from a cloud database.
- **Cancellation Insights** analyses historical CSV files in the browser. It includes Dataset Overview, Dataset Preview, Cancellation Overview, Cancellation Hotspots, Cancellation Patterns, Key Findings and Feature Engineering Insights.

Cancellation Insights keeps uploaded files and analysis in the browser. Predictions and Prediction History use the existing cloud service. Historical rates describe recorded outcomes. They provide no evidence of causation or statistical significance on their own.

## Run locally

Serve this directory over HTTP. For example, with Python installed, run:

    python -m http.server 5500 --bind 127.0.0.1

Open http://127.0.0.1:5500/. Use **Cancellation Insights** to choose a clearly labelled synthetic sample or upload your own UTF-8 CSV.

Run the regression tests with Node.js:

    node --test js/pattern-lab.test.mjs js/prediction-history.test.mjs

See the [Cancellation Insights methods and viva guide](RESEARCH_LAB_GUIDE.md).
