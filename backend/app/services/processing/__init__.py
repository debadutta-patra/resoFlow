# Copyright (C) 2026 resoFlow Authors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""Raw Bruker pseudo-3D data to a registered spectrum, with spex and NMRPipe.

spex writes and checks the NMRPipe scripts, resoFlow runs them in a throwaway container
and keeps the record. Users fill in values; no script text is ever accepted from them.
"""

CITATION = (
    "Delaglio, F., Grzesiek, S., Vuister, G.W. et al. NMRPipe: A multidimensional spectral "
    "processing system based on UNIX pipes. J Biomol NMR 6, 277-293 (1995). "
    "https://doi.org/10.1007/BF00197809"
)
