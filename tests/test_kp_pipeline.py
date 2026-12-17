import numpy as np
import pandas as pd

from ml.train_kp_forecaster import build_supervised, parse_year_file


def test_noaa_fixed_width_parser_expands_eight_three_hour_values():
    kp_values = [0, 3, 7, 10, 13, 17, 20, 23]
    line = "170101" + "2515" + "21" + "".join(f"{value:2d}" for value in kp_values)
    parsed = parse_year_file(2017, line)

    assert len(parsed) == 8
    assert parsed["kp"].tolist() == [0.0, 0.3, 0.7, 1.0, 1.3, 1.7, 2.0, 2.3]
    assert parsed["timestamp"].iloc[0] == pd.Timestamp("2017-01-01 00:00:00", tz="UTC")
    assert parsed["timestamp"].iloc[-1] == pd.Timestamp("2017-01-01 21:00:00", tz="UTC")


def test_supervised_target_is_next_three_hour_observation():
    timestamps = pd.date_range("2020-01-01", periods=100, freq="3h", tz="UTC")
    values = np.arange(100, dtype=float) % 10
    data = pd.DataFrame({"timestamp": timestamps, "kp": values})

    X, y, target_times = build_supervised(data)

    first_feature_time = X.index[0]
    first_position = timestamps.get_loc(first_feature_time)

    assert X.iloc[0]["kp_lag_1"] == values[first_position]
    assert y.iloc[0] == values[first_position + 1]
    assert target_times.iloc[0] == timestamps[first_position + 1]
    assert (target_times.iloc[0] - first_feature_time) == pd.Timedelta(hours=3)
