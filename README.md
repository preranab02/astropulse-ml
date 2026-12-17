# AstroPulse

AstroPulse is a space-weather dashboard with an additional reproducible machine-learning experiment for short-horizon geomagnetic activity forecasting.

## Machine-learning project: 3-hour-ahead Kp regression

The ML component predicts the next 3-hour planetary Kp observation from Kp values already observed. It uses a real historical geomagnetic dataset rather than generated demonstration rows.

### Dataset

**NOAA/NCEI Kp and Ap annual index files (1932–2017)**

- Dataset directory: https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/INDICES/KP_AP/
- NOAA/NCEI dataset description: https://www.ncei.noaa.gov/products/geomagnetic-indices
- Data format documentation: https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/INDICES/KP_AP/kp_ap.fmt
- Read-me: https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/INDICES/KP_AP/read-me.txt

The archive contains daily records with eight 3-hour planetary Kp measurements. The script downloads the annual files and expands them into a timestamped 3-hour time series. NOAA's format documentation describes Kp as a planetary geomagnetic activity index derived from observations at a network of geomagnetic observatories. The underlying Kp/Ap values are supplied by GFZ German Research Centre for Geosciences and distributed by NOAA/NCEI.

The selected archive range ends in 2017 because the linked annual-file directory provides complete year files through 2017; the 2018 file is a partial-year file. The final test period is therefore 2015–2017.

The completed experiment processed **92,544 historical observations**.

### Forecasting design

At observation time `t`, the model uses Kp at `t` and earlier observations to predict Kp at `t + 3 hours`. Features include:

- Recent Kp lags (3-hour, 6-hour, 9-hour, 12-hour, 24-hour, 48-hour, 3-day and 6-day lags).
- Rolling Kp mean, standard deviation and maximum over recent windows.
- Cyclical hour-of-day and day-of-year features.

The target is shifted one observation into the future. No future Kp measurement is used to construct the predictors. This is a one-step-ahead walk-forward setup: once a test-period observation has occurred, it can be used as a lag for the next prediction.

### Chronological evaluation

| Split | Period | Role |
|---|---|---|
| Training | 1932–2011 | Model fitting and time-series cross-validation |
| Validation | 2012–2014 | Later-period model check |
| Final test | 2015–2017 | Held-out final evaluation |

The final test period is not used for hyperparameter selection. The model uses `TimeSeriesSplit` inside the training period; rows are never randomly shuffled.

### Models and baselines

The primary model is `HistGradientBoostingRegressor`, with hyperparameters selected by randomized search using time-ordered cross-validation.

It is evaluated against:

1. **Persistence baseline:** predict that the next Kp value will equal the most recently observed Kp value.
2. **Rolling-mean baseline:** predict using the mean of the latest eight Kp observations.
3. **Training-mean baseline:** predict using the mean Kp from the development period.

Metrics reported for each are:

- **MAE:** mean absolute error, in Kp units.
- **RMSE:** root mean squared error, in Kp units.
- **R²:** coefficient of determination.

The report also includes MAE skill relative to the persistence baseline and permutation feature importance. A positive skill score means the model's MAE is lower than persistence; a negative score means persistence performed better.

### Final test results

The model was evaluated on the held-out 2015–2017 test period.

| Metric | Gradient Boosting Model | Persistence Baseline |
|---|---:|---:|
| MAE | **0.634** | 0.663 |
| RMSE | **0.818** | 0.884 |
| R² | **0.635** | 0.574 |

The model achieved approximately **4.45% lower MAE** than the persistence baseline.

This represents a measurable but modest improvement over a simple forecasting approach. The result demonstrates that the model added predictive value on this test period, although further evaluation would be needed to establish whether the improvement generalizes to other periods or forecasting conditions.

The evaluation metrics and predictions are saved in the `results/` directory.

## Run locally

Python 3.10+ is recommended.

### 1. Create and activate a virtual environment

macOS/Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
