"""Small numeric assertions with readable failure messages. All raise ``CheckError`` (an AssertionError)."""
import math


class CheckError(AssertionError):
    pass


def _fail(msg):
    raise CheckError(msg)


def truthy(cond, msg="condition is false"):
    if not cond:
        _fail(msg)
    return True


def finite(x, name="value"):
    vals = x if hasattr(x, "__iter__") else [x]
    for v in vals:
        if not math.isfinite(v):
            _fail("%s is not finite: %r" % (name, x))
    return x


def close(actual, expected, tol=1e-4, name="value"):
    """|actual - expected| <= tol."""
    if abs(actual - expected) > tol:
        _fail("%s: got %.6g, expected %.6g +/- %.3g (off by %.3g)" % (name, actual, expected, tol, abs(actual - expected)))
    return actual


def vec_close(actual, expected, tol=1e-4, name="vector"):
    """Component-wise closeness of two equal-length sequences."""
    a, e = list(actual), list(expected)
    if len(a) != len(e):
        _fail("%s: length %d vs %d" % (name, len(a), len(e)))
    for i, (x, y) in enumerate(zip(a, e)):
        if abs(x - y) > tol:
            _fail("%s[%d]: got %.6g, expected %.6g +/- %.3g (full: %s vs %s)" % (name, i, x, y, tol, tuple(a), tuple(e)))
    return actual


def between(x, lo, hi, name="value"):
    """lo <= x <= hi."""
    if not (lo <= x <= hi):
        _fail("%s = %.6g not in [%.6g, %.6g]" % (name, x, lo, hi))
    return x


def at_least(x, minimum, name="value"):
    if x < minimum:
        _fail("%s = %.6g < required minimum %.6g" % (name, x, minimum))
    return x


def at_most(x, maximum, name="value"):
    if x > maximum:
        _fail("%s = %.6g > allowed maximum %.6g" % (name, x, maximum))
    return x
