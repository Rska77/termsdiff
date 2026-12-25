"""Local tests for TermsDiff's deterministic rules.

The contract is a single self-contained GenVM module, so these tests stub
the ``genlayer`` package just enough to import it and exercise every rule
that decides what reaches storage: URL normalisation, the closed
vocabulary, the validator agreement rule, the material-change diff, and
the registry behaviour with the consensus reading replaced by a fixed one.

What this cannot prove: how live validators read a real page. That needs
a deployment, and the README says so plainly.

Run with:  python3 -m unittest discover -s tests -v
"""

import json
import sys
import types
import unittest
from pathlib import Path


def _install_genlayer_stub():
    genlayer = types.ModuleType("genlayer")

    class TreeMap(dict):
        def __class_getitem__(cls, item):
            return cls

    class u256(int):
        pass

    class Address:
        def __init__(self, value="0x0000000000000000000000000000000000000000"):
            self.as_hex = value

    def _decorator(fn):
        return fn

    gl = types.ModuleType("genlayer.gl")
    gl.Contract = object
    gl.public = types.SimpleNamespace(write=_decorator, view=_decorator)
    gl.message = types.SimpleNamespace(
        sender_address=Address("0x1111111111111111111111111111111111111111"))
    gl.nondet = types.SimpleNamespace()
    vm = types.ModuleType("genlayer.gl.vm")

    class Return:
        def __init__(self, calldata):
            self.calldata = calldata

    vm.Return = Return
    vm.UserError = type("UserError", (Exception,), {})
    vm.run_nondet_unsafe = lambda leader, validator: leader()
    gl.vm = vm
    genlayer.gl = gl
    genlayer.TreeMap = TreeMap
    genlayer.u256 = u256
    genlayer.Address = Address
    genlayer.__all__ = ["gl", "TreeMap", "u256", "Address"]
    sys.modules["genlayer"] = genlayer
    sys.modules["genlayer.gl"] = gl
    sys.modules["genlayer.gl.vm"] = vm


_install_genlayer_stub()
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "contracts"))
import termsdiff as td  # noqa: E402


def reading(**overrides):
    base = {
        "entitlement": "EXPLICIT",
        "reward_kind": "TOKEN",
        "kyc": "NOT_REQUIRED",
        "entry_cost": "FREE",
        "termination": "SILENT",
        "change_notice": "NOTICE_PROMISED",
        "flags": {
            "deadline_stated": True,
            "claim_process_stated": True,
            "allocation_stated": True,
            "snapshot_stated": True,
            "region_restrictions": False,
            "disclaimer_present": False,
        },
    }
    flags = overrides.pop("flags", {})
    base.update(overrides)
    base["flags"].update(flags)
    return base


class NormalizeUrl(unittest.TestCase):
    def test_tracking_fragment_and_case(self):
        self.assertEqual(
            td.normalize_url("https://Example.COM/terms/?utm_source=x#top"),
            "https://example.com/terms")

    def test_rejects_non_http_and_hostless(self):
        with self.assertRaises(ValueError):
            td.normalize_url("ftp://example.com/terms")
        with self.assertRaises(ValueError):
            td.normalize_url("https://localhost/terms")


class Canonicalize(unittest.TestCase):
    def test_extra_keys_dropped_and_case_normalised(self):
        raw = reading(entitlement="explicit")
        raw["reasoning"] = "because I said so"
        result = td.canonicalize_reading(raw)
        self.assertEqual(result["entitlement"], "EXPLICIT")
        self.assertNotIn("reasoning", result)

    def test_out_of_vocabulary_rejected(self):
        with self.assertRaises(ValueError):
            td.canonicalize_reading(reading(entitlement="GUARANTEED_RICHES"))

    def test_missing_flag_rejected(self):
        raw = reading()
        del raw["flags"]["deadline_stated"]
        with self.assertRaises(ValueError):
            td.canonicalize_reading(raw)


class Agreement(unittest.TestCase):
    def test_core_mismatch_never_agrees(self):
        self.assertFalse(td.readings_agree(
            reading(), reading(entitlement="DISCLAIMED")))

    def test_one_flag_slack_but_not_two(self):
        one = reading(flags={"snapshot_stated": False})
        two = reading(flags={"snapshot_stated": False, "deadline_stated": False})
        self.assertTrue(td.readings_agree(reading(), one))
        self.assertFalse(td.readings_agree(reading(), two))


class Diff(unittest.TestCase):
    def test_identical_readings_no_material_change(self):
        diff = td.diff_readings(reading(), reading())
        self.assertEqual(diff["verdict"], "NO_MATERIAL_CHANGE")
        self.assertEqual(diff["severity"], 0)
        self.assertEqual(diff["changes"], [])

    def test_disclaimer_landing_is_critical(self):
        diff = td.diff_readings(reading(), reading(
            entitlement="DISCLAIMED", flags={"disclaimer_present": True}))
        self.assertEqual(diff["verdict"], "CRITICAL_CHANGE")
        codes = [c["code"] for c in diff["changes"]]
        self.assertIn("ENTITLEMENT_DOWNGRADED", codes)
        self.assertIn("DISCLAIMER_ADDED", codes)

    def test_paid_entry_added_is_critical(self):
        diff = td.diff_readings(reading(), reading(entry_cost="PAID"))
        self.assertEqual(diff["verdict"], "CRITICAL_CHANGE")

    def test_kyc_and_deadline_loss_is_material(self):
        diff = td.diff_readings(reading(), reading(
            kyc="REQUIRED", flags={"deadline_stated": False}))
        self.assertEqual(diff["verdict"], "MATERIAL_CHANGE")
        self.assertEqual(diff["severity"], 55)

    def test_reward_removed_is_material(self):
        diff = td.diff_readings(reading(), reading(reward_kind="POINTS_ONLY"))
        self.assertEqual(diff["verdict"], "MATERIAL_CHANGE")
        self.assertIn("REWARD_REMOVED", [c["code"] for c in diff["changes"]])

    def test_improvement_only(self):
        worse = reading(kyc="REQUIRED", flags={"claim_process_stated": False})
        diff = td.diff_readings(worse, reading())
        self.assertEqual(diff["verdict"], "IMPROVEMENT_ONLY")
        self.assertLess(diff["severity"], 0)

    def test_mixed_change_reports_adverse_verdict(self):
        diff = td.diff_readings(
            reading(kyc="REQUIRED"),
            reading(flags={"allocation_stated": False}))
        self.assertEqual(diff["verdict"], "MATERIAL_CHANGE")
        directions = {c["direction"] for c in diff["changes"]}
        self.assertEqual(directions, {"ADVERSE", "FAVOURABLE"})


class Registry(unittest.TestCase):
    def setUp(self):
        self.contract = td.TermsDiff.__new__(td.TermsDiff)
        self.contract.snapshots = {}
        self.contract.checks = {}
        self.contract.url_snapshots = {}
        self.contract.url_checks = {}
        self.contract.snapshot_count = td.u256(0)
        self.contract.check_count = td.u256(0)
        self.next_reading = reading()
        self.contract._read_page = lambda url: self.next_reading

    def test_snapshot_then_check_material_change(self):
        sid = self.contract.snapshot("https://example.com/terms")
        self.assertEqual(sid, "1")
        self.next_reading = reading(kyc="REQUIRED")
        cid = self.contract.check("https://example.com/terms/")
        record = json.loads(self.contract.get_check(cid))
        self.assertEqual(record["verdict"], "MATERIAL_CHANGE")
        self.assertEqual(record["baseline_snapshot_id"], "1")

    def test_duplicate_baseline_rejected_without_flag(self):
        self.contract.snapshot("https://example.com/terms")
        with self.assertRaises(Exception):
            self.contract.snapshot("https://example.com/terms")
        sid = self.contract.snapshot("https://example.com/terms", True)
        self.assertEqual(sid, "2")
        baseline = json.loads(self.contract.get_baseline("https://example.com/terms"))
        self.assertEqual(baseline["revision"], 2)

    def test_check_without_baseline_rejected(self):
        with self.assertRaises(Exception):
            self.contract.check("https://example.com/never-seen")

    def test_check_does_not_move_baseline(self):
        self.contract.snapshot("https://example.com/terms")
        self.next_reading = reading(entitlement="DISCLAIMED")
        self.contract.check("https://example.com/terms")
        baseline = json.loads(self.contract.get_baseline("https://example.com/terms"))
        self.assertEqual(baseline["reading"]["entitlement"], "EXPLICIT")

    def test_history_and_stats(self):
        self.contract.snapshot("https://example.com/terms")
        self.contract.check("https://example.com/terms")
        history = json.loads(self.contract.get_history("https://example.com/terms"))
        self.assertEqual(len(history["snapshots"]), 1)
        self.assertEqual(len(history["checks"]), 1)
        stats = json.loads(self.contract.stats())
        self.assertEqual(stats["by_verdict"]["NO_MATERIAL_CHANGE"], 1)


if __name__ == "__main__":
    unittest.main()
