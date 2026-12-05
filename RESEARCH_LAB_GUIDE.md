# Cancellation Insights

## Run and demo

Serve the static frontend over local HTTP using the existing development server. Open **Cancellation Insights**. Choose **Synthetic sample with outcomes** for a reproducible synthetic example: 12 of 40 orders cancelled (30%). Four deliberately overlapping segments each show 10 of 20 cancellations (50%, or about 1.67× overall). These figures are features of the synthetic sample, not findings about real Olist customers or outputs of the ML model.

**Synthetic sample without outcomes** shows Dataset Overview and Dataset Preview. **Incomplete synthetic sample** includes blanks, a duplicate row and a missing city column. To analyse your own data, choose a UTF-8 CSV (5 MiB, 50,000 data rows, 100 columns). If a CSV declares `order_id` or a supported order-number alias, exact duplicate rows are collapsed and records with missing IDs or repeated IDs with differing rows are excluded. Otherwise rates describe distinct rows, which might not correspond to orders. Cancellation Overview reports recorded outcomes.

## Method

- The denominator is **total records with a known historical outcome** in the group after exclusions. Rates use cancellations divided by that denominator. Missing, conflicting and unsupported outcomes are counted separately. Overall rate uses every eligible labelled record, including records that lack geography or time.
- Historical status columns include `status`, `order_status`, and `cancellation_status`. Status values are case-insensitive: delivered = 0 and cancelled/canceled = 1. Explicit cancellation flags also accept 0/1 and true/false. Other statuses, inconsistent labels and blank labels are excluded.
- Location groups use state or region and city. Temporal groups use calendar month, weekday and hour. Dates such as `order_date` or `purchase_date` supply the year, month and day used to derive the weekday. An ISO timestamp supplies the hour in the clock time written in the file. Split `purchase_*` fields still work. A date-only record without a separate hour contributes to no hour group. Category aliases include `category` and `product_category`. Headers ignore case, spaces, hyphens and underscores.
- The rate ratio divides a group's cancellation rate by the overall rate. The ratio is undefined when the overall rate is zero. A hotspot needs **at least 10 known outcomes** and a rate above the overall rate. Report up to five, ordered by rate ratio, then known-outcome count, then alphabetically. Related features can produce overlapping groups. Each chart shows up to six segments with at least 10 known outcomes, ordered by labelled count. Panels with no eligible segments are hidden.

## Functions to explain

| Function | What it takes and returns |
|---|---|
| `parseCsv`, `endField`, `endRow` | Parse CSV text into headers, rows and missing counts while handling quotes, multiline cells and malformed widths. |
| `numberIn`, `calendar`, `readDate`, `dateParts` | Validate whole-number ranges and real dates, then extract month, weekday and hour from supported time columns. |
| `cellType` | Infers the display type of one nonblank field. Mixed types and missing cells are reported separately. |
| `classify` | Converts supported observed outcomes in one row to 0 or 1, or returns missing/unknown for exclusions. |
| `segmentKeys` | Returns the geography, time and category groups a labelled row can contribute to. |
| `discoverPatterns` | Counts missing fields and duplicates, selects eligible records, tallies cancellations and denominators, and returns rates and top five hotspots. |
| `observations` | Applies transparent rules to produce descriptive findings and suggested features to investigate. |
| `sampleCsv` | Generates a labelled, unlabelled, or incomplete synthetic CSV in memory. |
| `element`, `table`, `metrics` | Build text-only labels, tables and summary cards safely. |
| `drawBars`, `renderPattern` | Select and show labelled segment rates on a local canvas with an accessible data table. |
| `render` | Updates Dataset Overview, Dataset Preview, Cancellation Overview, Cancellation Hotspots, Cancellation Patterns, Key Findings and Feature Engineering Insights. |
| `loadDataset` | Reads a file or sample, ignores stale reads and handles errors before calling the calculation and render functions. |

## Viva questions

- **What does a hotspot measure?** It compares observed cancellation rates. Order Cancellation Prediction uses the trained model to estimate cancellation for one order.
- **Why use a minimum of 10?** A small segment can have an extreme rate by chance. The cutoff is a display rule. It does not establish confidence or significance.
- **Why exclude unknown labels?** Counting unknown outcomes as not cancelled would bias the rate downward.
- **Can groups overlap?** Yes. A cancellation can contribute to its state, its city and its month. Hotspot counts should not be added.
- **How are Key Findings produced?** The browser applies fixed rules to the counts and rates in the CSV.
- **Where does the data go?** Cancellation Insights processes CSV files and draws charts in the browser. Order Cancellation Prediction sends order details to the prediction service. Prediction History uses the cloud database.
