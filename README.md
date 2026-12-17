# AstroPulse

AstroPulse is a space-weather dashboard with an additional reproducible machine-learning experiment for short-horizon geomagnetic activity forecasting.

## Machine-learning project: 3-hour-ahead Kp regression

The ML component predicts the next 3-hour planetary Kp observation from Kp values already observed. It uses a real historical geomagnetic dataset rather than generated demonstration rows.

### Dataset

**NOAA/NCEI Kp and Ap annual index files (1932–2017)**

- Dataset directory: [NOAA/NCEI Kp and Ap archive](https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/INDICES/KP_AP/)
- NOAA/NCEI dataset description: [Geomagnetic Indices](https://www.ncei.noaa.gov/products/geomagnetic-indices)
- Data format documentation: [Kp/Ap format](https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/INDICES/KP_AP/kp_ap.fmt)
- Read-me: [Archive read-me](https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/INDICES/KP_AP/read-me.txt)

The archive contains daily records with eight 3-hour planetary Kp measurements. The script downloads the annual files and expands them into a timestamped 3-hour time series. NOAA's format documentation describes Kp as a planetary geomagnetic activity index derived from observations at a network of geomagnetic observatories. The underlying Kp/Ap values are supplied by GFZ German Research Centre for Geosciences and distributed by NOAA/NCEI.

The selected archive range ends in 2017 because the linked annual-file directory provides complete year files through 2017; the 2018 file is a partial-year file. The final test period is therefore 2015–2017.

The completed experiment processed **92,544 historical observations**.

### Forecasting design

At observation time `t`, the model uses Kp at `t` and earlier observations to predict Kp at `t + 3 hours`.

Features include:

- Recent Kp lags (3-hour, 6-hour, 9-hour, 12-hour, 24-hour, 48-hour, 3-day and 6-day lags).
- Rolling Kp mean, standard deviation and maximum over recent windows.
- Cyclical hour-of-day and day-of-year features.

The target is shifted one observation into the future. No future Kp measurement is used to construct the predictors. This is a one-step-ahead walk-forward setup: once a test-period observation has occurred, it can be used as a lag for the next prediction.

### Chronological evaluation

| **Split** | **Period** | **Role** |
|---|---|---|
| Training | 1932–2011 | Model fitting and time-series cross-validation |
| Validation | 2012–2014 | Later-period model check |
| Final test | 2015–2017 | Held-out final evaluation |

The final test period is not used for hyperparameter selection. The model uses `TimeSeriesSplit` inside the training period; rows are never randomly shuffled.

### Models and baselines

The primary model is `HistGradientBoostingRegressor`, with hyperparameters selected by randomized search using time-ordered cross-validation.

It is evaluated against:

1. **Persistence baseline:** Predict that the next Kp value will equal the most recently observed Kp value.
2. **Rolling-mean baseline:** Predict using the mean of the latest eight Kp observations.
3. **Training-mean baseline:** Predict using the mean Kp from the development period.

Metrics reported for each are:

- **MAE:** Mean absolute error, in Kp units.
- **RMSE:** Root mean squared error, in Kp units.
- **R²:** Coefficient of determination.

The report also includes MAE skill relative to the persistence baseline and permutation feature importance. A positive skill score means the model's MAE is lower than persistence; a negative score means persistence performed better.

### Final test results

The model was evaluated on the held-out 2015–2017 test period.

| **Metric** | **Gradient Boosting Model** | **Persistence Baseline** |
|---|---:|---:|
| MAE | **0.634** | 0.663 |
| RMSE | **0.818** | 0.884 |
| R² | **0.635** | 0.574 |

The model achieved approximately **4.4% lower MAE** than the persistence baseline.

This represents a measurable but modest improvement over a simple forecasting approach. The result demonstrates that the model added predictive value on this test period, although further evaluation would be needed to establish whether the improvement generalizes to other periods or forecasting conditions.

The evaluation metrics and predictions are saved in the `results/` directory.

## Run locally

Python 3.10+ is recommended.

### 1. Create and activate a virtual environment

macOS/Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

Windows:

```powershell
python -m venv .venv
.venv\Scripts\activate
```

### 2. Install dependencies

```bash
python -m pip install --upgrade pip
pip install -r requirements-ml.txt
pip install pytest
```

### 3. Run the tests

```bash
python -m pytest -v
```

### 4. Train and evaluate the model

```bash
python ml/train_kp_forecaster.py
```

Optional arguments:

```bash
python ml/train_kp_forecaster.py --refresh
python ml/train_kp_forecaster.py --search-iterations 5
```

## Generated outputs

The training script generates:

| **File** | **Description** |
|---|---|
| `models/kp_hgb_regressor.joblib` | Trained gradient boosting model |
| `results/kp_evaluation.json` | Evaluation metrics and experiment metadata |
| `results/kp_test_predictions.csv` | Actual and predicted test-period Kp values |
| `results/kp_feature_importance.csv` | Permutation feature importance |

The trained model and evaluation outputs are included in the repository. The raw historical NOAA dataset is downloaded and processed locally and is not included in Git.

## Existing EVA classifier

The original EVA safety-classification model is preserved separately in `models/eva_safety_model.pkl`. The Kp forecasting experiment is an additional machine-learning component and does not replace the original dashboard functionality.

## Limitations

- The model predicts planetary Kp, not solar flare intensity.
- The forecast horizon is one 3-hour observation ahead.
- The predictors use historical Kp values rather than solar-wind measurements.
- The evaluation uses a chronological holdout, with observed test-period values becoming available as lag features in subsequent predictions.
- Performance improvements over persistence are modest and should not be interpreted as evidence of operational forecasting reliability.
