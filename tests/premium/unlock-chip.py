#!/usr/bin/env python3
"""Dec 14 2026 design review #8: the Tap-to-play chip only counts a zone as 'playing to this phone' when the zone really plays a song
and the mini player agrees. Runs the node rule test (unlock-chip.mjs) and fails when it does."""
import subprocess, sys, os
here = os.path.dirname(os.path.abspath(__file__))
r = subprocess.run(['node', os.path.join(here, 'unlock-chip.mjs')], capture_output=True, text=True)
print(r.stdout + r.stderr); sys.exit(r.returncode)
