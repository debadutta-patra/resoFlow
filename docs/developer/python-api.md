# Python API reference

The `resoflow` package is the library layer between resoFlow and ChemEx. Its reference below is generated from docstrings with mkdocstrings. For how the pieces fit together, see [ChemEx integration](chemex-integration.md).

!!! note "Preliminary"
    Zensical's mkdocstrings support is preliminary: cross-reference backlinks are not available yet. Some functions lack docstrings and appear with signatures only.

## Job specification

::: resoflow.chemex_api.spec
    options:
      show_root_heading: false
      members_order: source

## Sessions, inspection and validation

::: resoflow.chemex_api.session
    options:
      show_root_heading: false
      members:
        - build_session
        - inspect_parameters
        - validate_inputs

## Running fits and simulations

::: resoflow.chemex_api.fit
    options:
      show_root_heading: false
      members:
        - run_fit

::: resoflow.chemex_api.simulate
    options:
      show_root_heading: false
      members:
        - run_simulation

## Version compatibility

::: resoflow.chemex_api.compat
    options:
      show_root_heading: false
