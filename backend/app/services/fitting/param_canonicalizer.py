import re
from dataclasses import dataclass
from typing import Iterable, Optional

#: A condition as ChemEx writes it into the name of a parameter: "T->25.0C", "[L]->1.000E-04M".
_CONDITION = re.compile(r"(T|B0|\[P\]|\[L\]|D2O)->([-+]?\d+(?:\.\d+)?(?:E[-+]?\d+)?)(?:C|MHZ|M)?")

#: How a condition is shown, in the order of a label.
CONDITION_TEXT = {
    "B0": "{} MHz",
    "T": "{} °C",
    "[P]": "[P] {} M",
    "[L]": "[L] {} M",
    "D2O": "D₂O {}",
}


def parse_condition(qualifier: str) -> Optional[tuple[str, str]]:
    """"T->25.0C" -> ("T", "25.0"), or None if it is no condition ("NUC->14N")."""
    match = _CONDITION.fullmatch(qualifier.strip().upper())
    return (match.group(1), match.group(2)) if match else None


def parse_conditions(text: str) -> dict[str, str]:
    """The conditions in a name or in a list of them: "KEX_AB, T->25.0C" -> {"T": "25.0"}."""
    return dict(c for c in map(parse_condition, text.strip().removesuffix("]").split(",")) if c)


def format_condition(condition: str, value: str) -> str:
    """("[L]", "1.000E-04") -> "[L] 0.0001 M"."""
    return CONDITION_TEXT[condition].format(f"{float(value):g}" if "E" in value else value)


def condition_label(text: str, shown: Optional[Iterable[str]] = None) -> str:
    """The conditions of a name for people, e.g. "35.0 °C, [L] 0.0001 M".

    ``shown`` limits them to those that tell the parameters of a step apart.
    """
    found = parse_conditions(text)
    return ", ".join(
        format_condition(c, found[c]) for c in CONDITION_TEXT if c in found and (shown is None or c in shown)
    )


def conditions_sort_key(text: str) -> tuple:
    """Sorts sets of conditions by their numbers, temperature first."""
    found = parse_conditions(text)
    return tuple(float(found.get(c, "-inf")) for c in ("T", "[P]", "[L]", "D2O", "B0"))


def varying_conditions(names: Iterable[str]) -> set[str]:
    """The conditions in which parameters of the same name differ, e.g. {"T"}."""
    values: dict[tuple[str, str], set[str]] = {}
    for key in map(canonicalize, names):
        for condition, value in parse_conditions(f"{key.conditions}, B0->{key.field}").items():
            values.setdefault((key.name, condition), set()).add(value)
    return {condition for (_, condition), found in values.items() if len(found) > 1}


@dataclass(frozen=True)
class CanonicalParamKey:
    """Canonical representation of a ChemEx parameter key."""
    name: str           # e.g. 'KEX_AB', 'PB', 'DW_AB', 'R2_A'
    scope: str          # 'global' or residue like '14N', '55N'
    field: Optional[str] = None  # e.g. '600.3MHZ' or None
    conditions: str = ""  # the others, e.g. 'T->25.0C, [L]->1.000E-04M'

    @property
    def is_global(self) -> bool:
        return self.scope == 'global'
    
    @property
    def is_exchange(self) -> bool:
        return self.name in ('KEX_AB', 'KEX', 'PB', 'PA', 'KAB', 'KBA')
    
    def matches(self, name: str, scope: str = 'global',
                field: Optional[str] = None,
                conditions: Optional[str] = None) -> bool:
        """Check if this key matches a query (name, scope[, field[, conditions]]).

        Name and scope must match exactly after normalization. `field` is
        opt-in: passing None keeps the historical behaviour of ignoring it,
        so existing callers are unaffected, while a caller that knows which
        static field it wants can say so. Ignoring the field silently
        matches whichever B0 block happens to come first, and for R2 across
        500/800 MHz that is a difference of tens of percent. The same holds
        for `conditions`, the temperature and the concentrations.
        """
        if self.name != name.upper():
            return False
        if conditions is not None and not self.matches_conditions(conditions):
            return False
        if field is not None and not self.matches_field(field):
            return False
        if scope == 'global' and self.is_global:
            return True
        return self.scope == normalize_scope(scope)

    def matches_field(self, field: str) -> bool:
        """Whether this key belongs to the given static field.

        Compares numerically where both sides parse, so "600.3MHZ",
        "600.3mhz" and "600.3" agree. A key with no field qualifier matches
        any request, since a single-field fit writes no qualifier at all.
        """
        if self.field is None:
            return True
        mine = parse_field_mhz(self.field)
        theirs = parse_field_mhz(field)
        if mine is None or theirs is None:
            return str(self.field).upper() == str(field).upper()
        return abs(mine - theirs) < 1e-6
    
    def matches_conditions(self, conditions: str) -> bool:
        """Whether no condition that both sides name differs.

        ChemEx names only those that a parameter depends on: Δω has the
        temperature, k_ex of the same fit the concentrations too.
        """
        mine, theirs = parse_conditions(self.conditions), parse_conditions(conditions)
        return all(theirs.get(c, value) == value for c, value in mine.items() if c != 'B0')

    def text(self, shown: Iterable[str] = ()) -> str:
        """The name with its scope and field, and those of its conditions that are in ``shown``."""
        parts = [self.name]
        if not self.is_global:
            parts.append(f'NUC->{self.scope}')
        parts += [c for c in self.conditions.split(', ') if (parse_condition(c) or ('',))[0] in shown]
        if self.field:
            parts.append(f'B0->{self.field}')
        return ', '.join(parts)

    def __str__(self) -> str:
        return self.text()


def parse_field_mhz(field: Optional[str]) -> Optional[float]:
    """Turn a ChemEx B0 qualifier such as "600.3MHZ" into MHz."""
    if field is None:
        return None
    text = str(field).upper().replace("MHZ", "").strip()
    try:
        return float(text)
    except ValueError:
        return None


def normalize_scope(scope: str) -> str:
    """Normalize a residue/scope identifier.
    '32' -> '32N', '14N' -> '14N', 'C14N' -> '14N', 'global' -> 'global'
    """
    s = scope.strip().upper()
    if s == 'GLOBAL' or s == '':
        return 'global'
    # Strip leading 'C' from forms like 'C14N'
    if s.startswith('C') and len(s) > 1 and s[1:2].isdigit():
        s = s[1:]
    # If purely numeric, append 'N'
    if s.isdigit():
        s = s + 'N'
    return s


def canonicalize(raw_name: str) -> CanonicalParamKey:
    """Parse a raw ChemEx parameter key into its canonical form."""
    cleaned = raw_name.strip().strip('"').strip("'").strip()
    # Only the brackets around a whole name: the last condition can be "[L]->1.000E-04M".
    cleaned = cleaned.removeprefix("[").removesuffix("]").strip()
    
    parts = [p.strip() for p in cleaned.split(',') if p.strip()]
    if not parts:
        return CanonicalParamKey(name="", scope="global", field=None)
    name = parts[0].upper()
    
    scope = 'global'
    field = None
    conditions = []

    for part in parts[1:]:
        if part.startswith('NUC->'):
            scope = normalize_scope(part[5:])
        elif part.upper().startswith('B0->'):
            field = part[4:].upper()
        elif parse_condition(part):
            conditions.append(part.upper())

    return CanonicalParamKey(name=name, scope=scope, field=field, conditions=', '.join(conditions))


def unique_names(raw_names: list[str]) -> list[str]:
    """The canonical name of each parameter, with the conditions that tell the parameters apart.

    With one temperature "KEX_AB, T->25.0C" is "KEX_AB"; with two both keep theirs.
    """
    varying = varying_conditions(raw_names)
    return [canonicalize(name).text(varying) for name in raw_names]


def find_parameter(query: str, raw_names: list[str]) -> Optional[int]:
    """Index of the parameter that ``query`` names, or None.

    Also None if the query gives no conditions and several sets of them have the parameter.
    """
    wanted = canonicalize(query)
    keys = [canonicalize(name) for name in raw_names]
    found = [
        i for i, key in enumerate(keys)
        if str(key).lower() == str(wanted).lower() and key.matches_conditions(wanted.conditions)
    ]
    return found[0] if found and len({keys[i].conditions for i in found}) == 1 else None


def canonicalize_header(header: str) -> list[CanonicalParamKey]:
    """Parse a full TSV header line into canonical keys.
    Handles the tab-separated bracket-enclosed format.
    """
    keys = []
    # Strip newline or trailing spaces
    header = header.strip()
    if not header:
        return keys
        
    cols = header.split('\t')
    for col in cols:
        col = col.strip()
        # skip empty columns or chisqr
        if not col or col.lower() in ('chisqr', 'chi2', 'chisq'):
            continue
        keys.append(canonicalize(col))
        
    return keys
