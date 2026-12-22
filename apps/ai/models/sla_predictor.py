"""Experimental SLA baseline trained on synthetic labels, not operational outcomes."""
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


def build_sla_model() -> Pipeline:
    """Sinh dữ liệu tổng hợp và train LogReg dự báo SLA breach."""
    rng = np.random.default_rng(42)
    samples = 2_500

    elapsed_ratio = rng.uniform(0, 1.4, samples)
    transfers = rng.integers(0, 5, samples)
    workload = rng.integers(1, 18, samples)
    remaining_steps = rng.integers(1, 7, samples)
    priority_weight = rng.integers(0, 4, samples)
    due_hours = rng.uniform(4, 72, samples)

    x = np.column_stack(
        [elapsed_ratio, transfers, workload, remaining_steps, priority_weight, due_hours]
    )

    logits = (
        -4.2
        + elapsed_ratio * 4.6
        + transfers * 0.48
        + workload * 0.11
        + remaining_steps * 0.23
        + priority_weight * 0.3
        - np.log1p(due_hours) * 0.12
    )
    probabilities = 1 / (1 + np.exp(-logits))
    labels = (rng.random(samples) < probabilities).astype(int)

    model = Pipeline(
        [
            ("scale", StandardScaler()),
            ("classifier", LogisticRegression(max_iter=1_000, random_state=42)),
        ]
    )
    model.fit(x, labels)
    return model


sla_model = build_sla_model()
