#!/usr/bin/env python3
"""Train and evaluate a three-hour-ahead planetary Kp regression model.

Dataset: NOAA/NCEI annual Kp/Ap index files, 1932-2017.
Forecast setup: at time t, use Kp observations available through t to predict Kp at t+3h.
Evaluation is chronological:
  train:      1932-2011
  validation: 2012-2014
  final test: 2015-2017

This is a walk-forward, one-step-ahead evaluation. Earlier observed Kp values
from the test period may be used as lag features for later test predictions,
which matches an operational setting where the latest observation is known.
"""
from __future__ import annotations

import argparse
import json
import logging
import time
from pathlib import Path
from typing import Iterable

import joblib
import numpy as np
import pandas as pd
import requests
from requests.adapters import HTTPAdapter
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.inspection import permutation_importance
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import RandomizedSearchCV, TimeSeriesSplit
from urllib3.util.retry import Retry

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
MODEL_DIR = ROOT / "models"
RESULTS_DIR = ROOT / "results"
ARCHIVE_URL = (
    "https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/"
    "INDICES/KP_AP/{year}"
)

TRAIN_END = "2011-12-31 23:59:59+00:00"
VALIDATION_START = "2012-01-01 00:00:00+00:00"
VALIDATION_END = "2014-12-31 23:59:59+00:00"
TEST_START = "2015-01-01 00:00:00+00:00"
TEST_END = "2017-12-31 23:59:59+00:00"

LAG_STEPS = (1, 2, 3, 4, 8, 16, 24, 48)
ROLLING_WINDOWS = (4, 8, 24, 48)


def make_session() -> requests.Session:
    retry = Retry(
        total=4,
        backoff_factor=0.6,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=frozenset(["GET"]),
    )
    session = requests.Session()
    session.mount("https://", HTTPAdapter(max_retries=retry))
    session.headers.update({"User-Agent": "AstroPulse-Kp-Research/1.0"})
    return session


def parse_year_file(year: int, content: str) -> pd.DataFrame:
    """Parse NOAA's fixed-width daily file into eight 3-hourly Kp rows/day.

    The file format documents YYMMDD in columns 1-6 and eight two-character
    Kp fields in columns 13-28. Kp values are encoded in tenths (e.g. 33 = 3.3).
    """
    records: list[dict] = []
    for line in content.splitlines():
        if len(line) < 28:
            continue
        date_code = line[0:6]
        if len(date_code) != 6 or not date_code.isdigit():
            continue

        yy, month, day = int(date_code[:2]), int(date_code[2:4]), int(date_code[4:6])
        full_year = 2000 + yy if yy <= 17 else 1900 + yy
        # Reject malformed lines and years that do not match the requested file.
        if full_year != year:
            continue
        try:
            day_start = pd.Timestamp(year=full_year, month=month, day=day, tz="UTC")
        except ValueError:
            continue

        kp_fields = [line[12 + 2 * i:14 + 2 * i].strip() for i in range(8)]
        for interval, raw_value in enumerate(kp_fields):
            if not raw_value or not raw_value.lstrip("+-").isdigit():
                continue
            encoded = int(raw_value)
            # Valid Kp encodings run from 0 to 90 in approximately 0.3 steps.
            if encoded < 0 or encoded > 90:
                continue
            timestamp = day_start + pd.Timedelta(hours=3 * interval)
            records.append({"timestamp": timestamp, "kp": encoded / 10.0})

    return pd.DataFrame.from_records(records, columns=["timestamp", "kp"])


def download_dataset(start_year: int, end_year: int, refresh: bool = False) -> pd.DataFrame:
    """Download the selected NOAA/NCEI annual files and cache parsed observations."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = DATA_DIR / f"noaa_kp_3hourly_{start_year}_{end_year}.csv"
    if cache_path.exists() and not refresh:
        logging.info("Loading cached dataset: %s", cache_path)
        cached = pd.read_csv(cache_path, parse_dates=["timestamp"])
        cached["timestamp"] = pd.to_datetime(cached["timestamp"], utc=True)
        return cached.sort_values("timestamp").drop_duplicates("timestamp").reset_index(drop=True)

    session = make_session()
    frames = []
    missing_years = []
    for year in range(start_year, end_year + 1):
        url = ARCHIVE_URL.format(year=year)
        logging.info("Downloading NOAA archive year %s", year)
        try:
            response = session.get(url, timeout=45)
            if response.status_code == 404:
                missing_years.append(year)
                logging.warning("Archive year %s was not found; skipping.", year)
                continue
            response.raise_for_status()
            parsed = parse_year_file(year, response.text)
            if parsed.empty:
                missing_years.append(year)
                logging.warning("No parseable observations in archive year %s.", year)
            else:
                frames.append(parsed)
        except requests.RequestException as exc:
            logging.warning("Could not retrieve %s: %s", year, exc)
        time.sleep(0.08)

    if not frames:
        raise RuntimeError(
            "No NOAA annual files could be parsed. Check internet access and the "
            "NOAA archive URL, then retry."
        )

    data = pd.concat(frames, ignore_index=True)
    data = (
        data.dropna(subset=["timestamp", "kp"])
        .drop_duplicates(subset=["timestamp"], keep="last")
        .sort_values("timestamp")
        .reset_index(drop=True)
    )
    if len(data) < 20_000:
        raise RuntimeError(
            f"Only {len(data):,} observations were retrieved. This is too little "
            "for the configured multi-decade experiment. Missing years: {missing_years}"
        )

    data.to_csv(cache_path, index=False)
    logging.info(
        "Saved %s observations to %s (missing years: %s)",
        f"{len(data):,}", cache_path, missing_years or "none"
    )
    return data


def build_supervised(data: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series, pd.Series]:
    """Create leakage-aware features for predicting the next 3-hour Kp value."""
    frame = data.copy()
    frame["timestamp"] = pd.to_datetime(frame["timestamp"], utc=True)
    frame = (
        frame.dropna(subset=["timestamp", "kp"])
        .drop_duplicates("timestamp")
        .sort_values("timestamp")
        .set_index("timestamp")
    )

    # Reindex to a regular 3-hour cadence. Missing measurements remain missing;
    # rows without the complete required history or next-step target are dropped.
    full_index = pd.date_range(
        frame.index.min().floor("3h"),
        frame.index.max().ceil("3h"),
        freq="3h",
        tz="UTC",
    )
    frame = frame.reindex(full_index)
    frame.index.name = "feature_time"

    X = pd.DataFrame(index=frame.index)
    for lag in LAG_STEPS:
        X[f"kp_lag_{lag}"] = frame["kp"].shift(lag - 1)

    for window in ROLLING_WINDOWS:
        history = frame["kp"].shift(0)
        X[f"kp_roll_mean_{window}"] = history.rolling(window, min_periods=window).mean()
        X[f"kp_roll_std_{window}"] = history.rolling(window, min_periods=window).std()
        X[f"kp_roll_max_{window}"] = history.rolling(window, min_periods=window).max()

    target_time = X.index + pd.Timedelta(hours=3)
    hour = target_time.hour.to_numpy()
    day_of_year = target_time.dayofyear.to_numpy()
    X["hour_sin"] = np.sin(2 * np.pi * hour / 24)
    X["hour_cos"] = np.cos(2 * np.pi * hour / 24)
    X["day_of_year_sin"] = np.sin(2 * np.pi * day_of_year / 365.25)
    X["day_of_year_cos"] = np.cos(2 * np.pi * day_of_year / 365.25)

    y = frame["kp"].shift(-1)
    target_timestamps = pd.Series(target_time, index=X.index, name="target_timestamp")
    valid = X.notna().all(axis=1) & y.notna()
    X = X.loc[valid].astype(float)
    y = y.loc[valid].astype(float)
    target_timestamps = target_timestamps.loc[valid]
    return X, y, target_timestamps


def metric_bundle(actual: pd.Series, predicted: np.ndarray) -> dict:
    return {
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
        "r2": float(r2_score(actual, predicted)),
    }


def chronological_masks(target_times: pd.Series) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    times = pd.to_datetime(target_times, utc=True)
    train = times <= pd.Timestamp(TRAIN_END)
    validation = (times >= pd.Timestamp(VALIDATION_START)) & (
        times <= pd.Timestamp(VALIDATION_END)
    )
    test = (times >= pd.Timestamp(TEST_START)) & (times <= pd.Timestamp(TEST_END))
    return train.to_numpy(), validation.to_numpy(), test.to_numpy()


def run_training(data: pd.DataFrame, search_iterations: int = 12) -> dict:
    X, y, target_times = build_supervised(data)
    train_mask, val_mask, test_mask = chronological_masks(target_times)

    if train_mask.sum() < 10_000 or val_mask.sum() < 1_000 or test_mask.sum() < 1_000:
        raise RuntimeError(
            "Not enough observations in the configured year splits. "
            "Check that the downloaded archive includes data through 2017."
        )

    X_train, y_train = X.loc[train_mask], y.loc[train_mask]
    X_val, y_val = X.loc[val_mask], y.loc[val_mask]
    X_test, y_test = X.loc[test_mask], y.loc[test_mask]
    test_times = target_times.loc[test_mask]

    # TimeSeriesSplit keeps each validation fold later than its training fold.
    estimator = HistGradientBoostingRegressor(
        loss="squared_error",
        early_stopping=False,
        random_state=42,
    )
    parameter_space = {
        "learning_rate": [0.03, 0.05, 0.08, 0.1],
        "max_iter": [150, 250, 350],
        "max_leaf_nodes": [15, 25, 31, 47],
        "min_samples_leaf": [30, 60, 100],
        "l2_regularization": [0.0, 0.1, 1.0, 5.0],
    }
    search = RandomizedSearchCV(
        estimator=estimator,
        param_distributions=parameter_space,
        n_iter=search_iterations,
        scoring="neg_mean_absolute_error",
        cv=TimeSeriesSplit(n_splits=4),
        random_state=42,
        n_jobs=-1,
        verbose=1,
        refit=True,
    )
    logging.info("Tuning HistGradientBoostingRegressor with time-ordered CV.")
    search.fit(X_train, y_train)
    tuned_model = search.best_estimator_

    # Validation is a separate, later period used to check model-vs-baseline behavior.
    validation_model_pred = tuned_model.predict(X_val)
    validation_persistence = X_val["kp_lag_1"].to_numpy()
    validation_mean = np.full(len(y_val), float(y_train.mean()))
    validation_results = {
        "hist_gradient_boosting": metric_bundle(y_val, validation_model_pred),
        "persistence_last_observation": metric_bundle(y_val, validation_persistence),
        "training_mean": metric_bundle(y_val, validation_mean),
    }

    # Final fit uses train + validation. The final 2015-2017 test period stays untouched.
    X_development = pd.concat([X_train, X_val])
    y_development = pd.concat([y_train, y_val])
    final_model = HistGradientBoostingRegressor(
        loss="squared_error",
        early_stopping=False,
        random_state=42,
        **search.best_params_,
    )
    final_model.fit(X_development, y_development)

    test_model_pred = final_model.predict(X_test)
    test_persistence = X_test["kp_lag_1"].to_numpy()
    test_rolling_mean = X_test["kp_roll_mean_8"].to_numpy()
    test_training_mean = np.full(len(y_test), float(y_development.mean()))

    test_results = {
        "hist_gradient_boosting": metric_bundle(y_test, test_model_pred),
        "persistence_last_observation": metric_bundle(y_test, test_persistence),
        "rolling_mean_8_observations": metric_bundle(y_test, test_rolling_mean),
        "development_period_mean": metric_bundle(y_test, test_training_mean),
    }

    persistence_mae = test_results["persistence_last_observation"]["mae"]
    model_mae = test_results["hist_gradient_boosting"]["mae"]
    skill_vs_persistence_pct = (
        (persistence_mae - model_mae) / persistence_mae * 100
        if persistence_mae > 0 else None
    )

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(final_model, MODEL_DIR / "kp_hgb_regressor.joblib")

    predictions = pd.DataFrame({
        "timestamp_utc": pd.to_datetime(test_times).astype(str).to_numpy(),
        "actual_kp": y_test.to_numpy(),
        "model_prediction": test_model_pred,
        "persistence_prediction": test_persistence,
        "rolling_mean_prediction": test_rolling_mean,
        "training_mean_prediction": test_training_mean,
    })
    predictions.to_csv(RESULTS_DIR / "kp_test_predictions.csv", index=False)

    # Permutation importance is estimated on a deterministic sample of the test set.
    sample_n = min(5_000, len(X_test))
    sample_idx = X_test.sample(n=sample_n, random_state=42).index
    importance = permutation_importance(
        final_model,
        X_test.loc[sample_idx],
        y_test.loc[sample_idx],
        n_repeats=3,
        random_state=42,
        scoring="neg_mean_absolute_error",
        n_jobs=-1,
    )
    importance_rows = sorted(
        [
            {"feature": name, "mae_permutation_importance": float(value)}
            for name, value in zip(X.columns, importance.importances_mean)
        ],
        key=lambda row: row["mae_permutation_importance"],
        reverse=True,
    )
    pd.DataFrame(importance_rows).to_csv(
        RESULTS_DIR / "kp_feature_importance.csv", index=False
    )

    report = {
        "project": "AstroPulse",
        "task": "one-step-ahead (3-hour) planetary Kp regression",
        "dataset": {
            "name": "NOAA/NCEI Kp and Ap annual index files",
            "source_url": "https://www.ngdc.noaa.gov/stp/space-weather/geomagnetic-data/INDICES/KP_AP/",
            "source_provider": "GFZ German Research Centre for Geosciences; distributed by NOAA NCEI",
            "coverage_requested": f"{data['timestamp'].min()} to {data['timestamp'].max()}",
            "observations": int(len(data)),
            "cadence": "3 hours",
            "target_scale": "Kp index, 0 to 9",
        },
        "forecast_design": {
            "forecast_horizon": "3 hours",
            "features": list(X.columns),
            "feature_rule": "Only current and earlier observed Kp values are used; target is next 3-hour observation.",
            "evaluation_mode": "walk-forward one-step-ahead; observed prior test-period Kp values become available as later lags",
        },
        "chronological_split": {
            "train": "1932-01-01 through 2011-12-31",
            "validation": "2012-01-01 through 2014-12-31",
            "test": "2015-01-01 through 2017-12-31",
            "train_rows": int(len(X_train)),
            "validation_rows": int(len(X_val)),
            "test_rows": int(len(X_test)),
            "random_shuffling": False,
            "cv": "4-fold TimeSeriesSplit on training period only",
        },
        "model": {
            "name": "HistGradientBoostingRegressor",
            "best_parameters": search.best_params_,
            "best_training_cv_mae": float(-search.best_score_),
            "random_state": 42,
        },
        "validation_metrics": validation_results,
        "final_test_metrics": test_results,
        "mae_skill_vs_persistence_pct": float(skill_vs_persistence_pct)
        if skill_vs_persistence_pct is not None else None,
        "top_permutation_features": importance_rows[:10],
        "caveats": [
            "Metrics must be generated by running this script; no result is hard-coded.",
            "The 2015-2017 final test period is held out from model selection.",
            "Kp is a geomagnetic activity index, not a direct measure of solar flare intensity.",
            "This is a one-step-ahead walk-forward experiment, not a multi-day forecast.",
        ],
    }
    (RESULTS_DIR / "kp_evaluation.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start-year", type=int, default=1932)
    parser.add_argument("--end-year", type=int, default=2017)
    parser.add_argument("--refresh", action="store_true", help="Redownload annual files.")
    parser.add_argument("--search-iterations", type=int, default=12)
    parser.add_argument(
        "--local-csv",
        type=Path,
        help="Optional CSV with timestamp,kp columns; bypasses NOAA archive download.",
    )
    args = parser.parse_args()

    if args.start_year > 1932 or args.end_year < 2017:
        parser.error("The fixed evaluation split requires coverage from 1932 through 2017.")
    if args.search_iterations < 1 or args.search_iterations > 40:
        parser.error("--search-iterations must be between 1 and 40.")

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)s | %(message)s",
    )

    if args.local_csv:
        data = pd.read_csv(args.local_csv, parse_dates=["timestamp"])
        data["timestamp"] = pd.to_datetime(data["timestamp"], utc=True)
        data = data[["timestamp", "kp"]]
    else:
        data = download_dataset(args.start_year, args.end_year, refresh=args.refresh)

    report = run_training(data, search_iterations=args.search_iterations)
    print(json.dumps(report, indent=2))
    print("\nTraining complete. See results/kp_evaluation.json.")


if __name__ == "__main__":
    main()
