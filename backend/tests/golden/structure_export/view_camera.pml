# resoFlow Structure Export (PyMOL)
#
# Everything below is literal: the metric value of every residue is written out
# by resoFlow, so the script needs no Python and cannot recompute anything.
#
# Columns used:
#   B  = metric value (signed when the metric is signed; |value| otherwise)
#   Q  = 1 for residues with a value, 0 for residues without one
#
# Putty width follows |B| (cartoon_putty_transform 3 = absolute), which is why a
# signed metric can still colour by sign while its width stays non-negative.

# Analysis: CEST Figure 2 (UUID: abcdef12-3456-7890-abcd-ef1234567890)
# Step: STEP2
# Metric: dw_AB (dw_ab) [ppm]
# Structure: structures/9jmt.cif
# Numbering: auth
# Colour range: -6.523 .. 6.523 (signed)
# Palette: blue_white_red
# resoFlow version: 2026.12
# Script format: 2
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

# ---- Metric values ---------------------------------------------------------
cmd.alter("/A/14", "b=6.523000")
cmd.alter("/A/14", "q=1.0")
cmd.alter("/A/23", "b=-4.232000")
cmd.alter("/A/23", "q=1.0")
cmd.alter("/A/150A", "b=1.500000")
cmd.alter("/A/150A", "q=1.0")
# Fitted but no value (Q stays 0 so these read as "no value", not as data):
#   30N A30 ALA

# ---- Putty (width) ---------------------------------------------------------
# There is no "cartoon_putty" setting in every PyMOL build -- the radius
# profile is driven by these four. 3 = absolute value of B, so a signed metric
# still gives a non-negative width. Where the build does not render putty the
# cartoon stays uniform and the colour still carries the metric.
cmd.set("cartoon_putty_transform", 3)
cmd.set("cartoon_putty_scale_min", 0.2)
cmd.set("cartoon_putty_scale_max", 1.5)
cmd.set("cartoon_putty_range", 6.523)

# ---- Colour by B-factor ----------------------------------------------------
# Each stop is a real colour, and `spectrum` takes them as a colour list.
# A named ramp does not work here -- PyMOL reads an unknown palette name as a
# list of colours and splits it on underscores.
cmd.set_color("rw_bwr_0", [0.216, 0.306, 0.722])
cmd.set_color("rw_bwr_1", [1.000, 1.000, 1.000])
cmd.set_color("rw_bwr_2", [0.875, 0.231, 0.231])
cmd.spectrum("b", "rw_bwr_0 rw_bwr_1 rw_bwr_2", "polymer and q>0", minimum=-6.523, maximum=6.523)

# ---- Residues without a value ---------------------------------------------
cmd.set_color("rw_no_data", [0.733, 0.733, 0.733])
cmd.color("rw_no_data", "polymer and q=0")
cmd.set("cartoon_putty_radius", 0.05, "polymer and q=0")

# ---- View ------------------------------------------------------------------
# Camera captured in resoFlow (best effort: projection differs slightly).
cmd.set_view([0.948683, -0.169031, 0.267261, 0.000000, 0.845154, 0.534522, -0.316228, -0.507093, 0.801784, 0.000000, 0.000000, -33.674916, 1.000000, 2.000000, 3.000000, 0.100000, 69.674916, -45.000000])
cmd.bg_color("white")
