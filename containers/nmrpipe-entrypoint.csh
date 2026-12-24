#!/bin/csh -f
# Set up NMRPipe the way its own init script does, then run the given command.
source /opt/nmrpipe/nmrInit.com
# The init script puts the current folder first, where a file could stand in for a program.
# Some of NMRPipe's scripts need it, so it goes last.
set path = ($path[2-] .)
echo "NMRPipe installation `cat /opt/nmrpipe/VERSION`"
exec $argv:q
