# 0065: Chiefs and heads read the handbooks of every department

Date: 1 January 2027. Status: in force. Changes who reads in [0049](0049-position-handbooks.md).

Marketing writes about the work of other departments, and chiefs are asked about positions outside their own.
Until now a chief or head saw only the books of their department, and only the CEOs saw all.

- Whoever holds a chief or head position (`private.my_led_unit`: second sign-in step, conduct signed) reads the
  published books of all positions in all departments, and the PDF of each department.
- They choose the department in the Handbook tab of their own page. The pages of other departments, with
  their people, numbers and projects, stay closed to them.
- Reading only. Drafts, writing and older versions stay with the Chairman and the CEOs; a department PDF is
  replaced by its own chief or head. Books without a department (board, CEO, plain Member) stay with the CEOs.
- The Head of Security Team leads a team inside Operations, not a department, and reads what a member reads.

Checks: `scripts/lib/handbooks.checks.mjs`, `scripts/local-staging/handbook-readers.sql`.
