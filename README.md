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

**No metric is prewritten or guaranteed.** Results are created by running the training script against the downloaded NOAA/NCEI dataset.

## Run locally

Python 3.10+ is recommended.

### 1. Create and activate a virtual environment

macOS/Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

Windows PowerShell:

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
```

### 2. Install dependencies

```bash
python -m pip install --upgrade pip
python -m pip install -r requirements-ml.txt
```

### 3. Train and evaluate

From the repository root:

```bash
python ml/train_kp_forecaster.py
```

The first run downloads the annual NOAA/NCEI files. The parsed dataset is cached locally, so subsequent runs do not need to download it again.

To force a fresh download:

```bash
python ml/train_kp_forecaster.py --refresh
```

To run a shorter hyperparameter search:

```bash
python ml/train_kp_forecaster.py --search-iterations 5
```

### 4. Inspect outputs

After a successful run:

```text
data/noaa_kp_3hourly_1932_2017.csv
models/kp_hgb_regressor.joblib
results/kp_evaluation.json
results/kp_test_predictions.csv
results/kp_feature_importance.csv
```

- `kp_evaluation.json` records data coverage, split sizes, chosen parameters, validation metrics and final test metrics.
- `kp_test_predictions.csv` contains timestamped held-out predictions and baseline predictions.
- `kp_feature_importance.csv` contains permutation importance estimated on a reproducible sample of the test period.
- `kp_hgb_regressor.joblib` is the fitted regression model.

Generated data, model binaries and evaluation outputs are ignored by Git by default. If you want to publish a particular run, review the data size and source terms, then deliberately add the exact outputs you intend to share.

## Run tests

The lightweight tests validate the NOAA fixed-width parser and the one-step-ahead feature/target alignment without downloading the full archive:

```bash
python -m pip install pytest
python -m pytest
```

## Existing EVA classifier

The original `models/eva_safety_model.pkl` is preserved. It is a `RandomForestClassifier`, which is a classification artifact and not the regression model described above. The Kp forecasting model is a separate task and is saved as `models/kp_hgb_regressor.joblib` after training.

## Limitations

- Kp is a geomagnetic activity index; it is not a direct solar-flare intensity measurement.
- The model predicts one 3-hour step ahead, not a multi-day space-weather forecast.
- Historical Kp patterns alone cannot capture every driver of geomagnetic activity. A stronger future version could add lagged solar-wind measurements (for example, IMF Bz and solar-wind speed) from a separately documented source.
- A walk-forward test allows earlier observations from the test period to become known inputs for later predictions. This matches repeated operational nowcasting, but it is not a single forecast made once at the start of the test period.
- Performance should be judged against persistence. A complex model that does not beat persistence is not a successful forecasting improvement.
