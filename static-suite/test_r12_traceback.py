"""python.run receipts stamped on one Python version still match on another."""

import unittest

from r12_traceback import same_traceback_output

RECEIPT_311 = """checking
Traceback (most recent call last):
  File "/tmp/r12_stamp_2ouriiji/attempt1.py", line 3, in <module>
    result = evaluate(rows)
  File "/tmp/r12_stamp_2ouriiji/checker.py", line 9, in evaluate
    assert total == 4
AssertionError: wrong total
"""

LIVE_313 = """checking
Traceback (most recent call last):
  File "<string>", line 1, in <module>
    import attempt1
  File "/tmp/r12_rcpt_case_x8ubbe23/attempt1.py", line 3, in <module>
    result = evaluate(rows)
             ~~~~~~~~^^^^^^
  File "/tmp/r12_rcpt_case_x8ubbe23/checker.py", line 9, in evaluate
    assert total == 4
           ^^^^^^^^^^
AssertionError: wrong total
"""


class TracebackCompareTests(unittest.TestCase):
    def test_decoration_differences_match(self):
        receipt = RECEIPT_311.replace('Traceback (most recent call last):\n', 'Traceback (most recent call last):\n  File "<string>", line 1, in <module>\n')
        self.assertTrue(same_traceback_output(receipt, LIVE_313))

    def test_frozen_line_numbers_ignored(self):
        a = 'Traceback (most recent call last):\n  File "<frozen runpy>", line 291, in run_path\n  File "/tmp/a/x.py", line 2, in <module>\nValueError: bad\n'
        b = 'Traceback (most recent call last):\n  File "<frozen runpy>", line 294, in run_path\n  File "/tmp/b/x.py", line 2, in <module>\n    f()\n    ~^^\nValueError: bad\n'
        self.assertTrue(same_traceback_output(a, b))

    def test_real_differences_still_fail(self):
        self.assertFalse(same_traceback_output(RECEIPT_311, RECEIPT_311.replace("wrong total", "other")))
        self.assertFalse(same_traceback_output(RECEIPT_311, RECEIPT_311.replace("line 9", "line 10")))
        self.assertFalse(same_traceback_output(RECEIPT_311, RECEIPT_311.replace("checking", "done")))
        self.assertFalse(same_traceback_output("ok\n", "ok\n"))


if __name__ == "__main__":
    unittest.main()
