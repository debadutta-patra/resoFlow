# TOML contract

ChemEx reads TOML files, and both the backend and the frontend write them. The frontend writes `method.toml` and `parameters.toml` live in the editors; the backend writes them for runs. The two must produce **byte-identical** output for the same configuration, or a user would see one file and ChemEx would run another.

The coding-agent skill `method-toml-change` has the full procedure.

## The codecs

| File | Backend | Frontend |
| --- | --- | --- |
| `method.toml` | `services/fitting/method_emitter.py` (source of truth) | `lib/methodToml.ts`, `lib/methodGrammar.ts` |
| `parameters.toml` | Parameter emitter and parser in `services/fitting/` | `lib/parameterToml.ts` |
| Experiment files | `services/fitting/experiments/{cest,cpmg}_builder.py` | Preview only |

## Contract tests

Each contract is pinned by a shared fixture set that both suites read: the backend test emits or parses, and the frontend test must produce the same bytes.

| Contract | Fixture set | Backend test | Frontend test |
| --- | --- | --- | --- |
| Method emission | Shared emit cases | `test_method_emit_contract.py` | `methodToml.contract.test.ts` |
| Method grammar | Method grammar cases | `test_method_grammar_contract.py` | `methodGrammar.contract.test.ts` |
| Method templates | Method template cases | `test_method_templates.py` | `methodTemplates.contract.test.ts` |
| Published examples (the ones on the reference page) | `docs/examples/method/` | `test_docs_method_examples.py` | `docsExamples.contract.test.ts` |
| Internal example corpus | Fixture pool, richer than the page | `test_method_docs_examples.py` | — |
| Parameter files | Parameter file cases | `test_parameter_contract.py` | `parameterToml.contract.test.ts` |

## Changing the grammar

1. Change the backend emitter and parser first.
2. Add or update a case in the shared fixture with the configuration and the expected TOML.
3. Run the backend contract tests to pin the bytes.
4. Change the frontend codec until its contract tests pass against the same fixture.
5. If the change affects documented syntax, add an example (next section).

## Documentation examples are tested

Every method example in [Method TOML](../reference/method-toml.md) is parsed, emitted and round-tripped, exactly like the examples in the contract suite. The published files are docs-owned and live under `docs/examples/method/`, never in the test fixtures, because nothing in the fixtures is cleared for distribution. `tests/test_docs_method_examples.py` pins them: it fails if an example cannot be re-emitted to its own bytes, if ChemEx will not read it, or if the reference page includes a different set of files. To add one:

1. Add the example under `docs/examples/method/`, in the canonical form the emitters produce.
2. Run `uv run pytest tests/test_docs_method_examples.py`: it parses, re-emits and compares, and reads the file with ChemEx.
3. Include the file in the reference page with a snippet line.

Never paste TOML into the docs by hand: a pasted example drifts, and nothing tests it.
