"""Download the UCI Heart Disease dataset (processed files) from the official UCI repository.

Source: Janosi, Steinbrunn, Pfisterer, Detrano (1988). Heart Disease [Dataset].
UCI Machine Learning Repository. https://doi.org/10.24432/C52P4X  (CC BY 4.0)
"""
from pathlib import Path
from urllib.request import urlopen

BASE = "https://archive.ics.uci.edu/ml/machine-learning-databases/heart-disease/"
FILES = {
    "cleveland": "processed.cleveland.data",
    "hungarian": "processed.hungarian.data",
    "switzerland": "processed.switzerland.data",
    "va": "processed.va.data",
}
RAW = Path(__file__).parent / "raw"


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    for site, name in FILES.items():
        target = RAW / name
        if target.exists():
            print(f"exists  {name}")
            continue
        with urlopen(BASE + name, timeout=60) as r:
            data = r.read()
        target.write_bytes(data)
        print(f"saved   {name} ({len(data)} bytes, site={site})")


if __name__ == "__main__":
    main()
