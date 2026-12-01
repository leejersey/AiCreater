"""Whose a row is: one rule for every 选题 / 拆解 record (course routes are checked by path in services/api/accounts.py).
A row without an owner belongs to the signed-out local mode only; an owned row only to its owner."""


def owns(row_owner, owner_id):
    return str(row_owner) == str(owner_id) if row_owner else not owner_id
