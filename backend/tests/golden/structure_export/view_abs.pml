# resoFlow Structure Export (PyMOL)
#
# Everything below is literal: the metric value of every residue is written out
# by resoFlow, so the script needs no Python and cannot recompute anything.
#
# Columns used:
#   partial_charge = metric value, with its sign
#   B  = tube width, from |value| (PyMOL can only take a putty width from B)
#   Q  = 1 for residues with a value, 0 for residues without one
#
# To colour by the metric again, use partial_charge in place of b.

# Analysis: CEST Figure 2 (UUID: abcdef12-3456-7890-abcd-ef1234567890)
# Step: STEP2
# Metric: dw_AB (dw_ab) [ppm]
# Structure: structures/9jmt.cif
# Numbering: auth
# Colour range: 1.500 .. 6.523 (magnitude)
# Palette: viridis
# resoFlow version: 2026.12
# Script format: 3
#
# This script loads the structure and reproduces the resoFlow view.

# ---- Load structure --------------------------------------------------------
# The structure is expected next to this script (the ZIP bundle ships it).
cmd.load("9jmt.cif", "structure")
cmd.hide("everything", "structure")
cmd.show("cartoon", "structure")
cmd.color("grey70", "structure")

# ---- Reset the value columns ----------------------------------------------
cmd.alter("structure", "b=0.0")
cmd.alter("structure", "q=0.0")
cmd.alter("structure", "partial_charge=0.0")

# ---- Metric values ---------------------------------------------------------
# The colour follows the magnitude, which goes into B. The metric
# itself keeps its sign in partial_charge.
cmd.alter("structure and chain A and resi 14", "partial_charge=6.523000")
cmd.alter("structure and chain A and resi 14", "b=6.523000")
cmd.alter("structure and chain A and resi 14", "q=1.0")
cmd.alter("structure and chain A and resi 23", "partial_charge=-4.232000")
cmd.alter("structure and chain A and resi 23", "b=4.232000")
cmd.alter("structure and chain A and resi 23", "q=1.0")
cmd.alter("structure and chain A and resi 150A", "partial_charge=1.500000")
cmd.alter("structure and chain A and resi 150A", "b=1.500000")
cmd.alter("structure and chain A and resi 150A", "q=1.0")
# Fitted but no value (Q stays 0 so these read as "no value", not as data):
#   30N A30 ALA

# ---- Colour by B-factor ----------------------------------------------------
# Each stop is a real colour, and `spectrum` takes them as a colour list.
# A named ramp does not work here -- PyMOL reads an unknown palette name as a
# list of colours and splits it on underscores.
cmd.set_color("rw_viridis_0", [0.267, 0.004, 0.329])
cmd.set_color("rw_viridis_1", [0.231, 0.322, 0.545])
cmd.set_color("rw_viridis_2", [0.129, 0.569, 0.549])
cmd.set_color("rw_viridis_3", [0.369, 0.788, 0.384])
cmd.set_color("rw_viridis_4", [0.992, 0.906, 0.145])
cmd.spectrum("b", "rw_viridis_0 rw_viridis_1 rw_viridis_2 rw_viridis_3 rw_viridis_4", "polymer and q>0", minimum=1.500000, maximum=6.523000)

# ---- Residues without a value ---------------------------------------------
cmd.set_color("rw_no_data", [0.733, 0.733, 0.733])
cmd.color("rw_no_data", "polymer and q=0")

# ---- Tube width ------------------------------------------------------------
# The colours are set, so B is free to carry the width.
cmd.alter("structure", "b=0.125")
cmd.alter("structure and chain A and resi 14", "b=1.500")
cmd.alter("structure and chain A and resi 23", "b=0.907")
cmd.alter("structure and chain A and resi 150A", "b=0.200")
# Transform 7 takes B as it is: tube radius = B * cartoon_putty_radius.
cmd.set("cartoon_putty_transform", 7)
cmd.set("cartoon_putty_radius", 0.4)
cmd.set("cartoon_putty_scale_min", 0.0)
cmd.set("cartoon_putty_scale_max", 1.5)
cmd.cartoon("putty", "structure")

# ---- View ------------------------------------------------------------------
cmd.orient("polymer")
cmd.bg_color("white")
