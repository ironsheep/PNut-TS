PNut-TS GOLD jobs - compile on Windows with PNut

This folder holds one subfolder per job, and a zip of each. prep-jobs.sh
built them in the container. Each job folder is flat:

  *.spin2      every source in the suite, so child objects resolve
  data files   the files named by FILE directives (fonts, .dat, .bin)
  files.txt    what to compile, one "<flag> <source>" per line
  build.ps1    the compile script, the same in every folder

The jobs:

  COV-tests  every COV-tests source; -cd for debug_*, isp_*, coverage_debug_*
             and coverage_clock_003, -c for the rest
  TOF        the TOF sources; -cd for demo_180*, -c for the rest
  BLDC       the BLDC motor-driver sources, all -c
  WUMMI      FG1, Main and Mustererkennung only, all -cd

To run a job, open a PowerShell window in its folder and enter:

    powershell -ExecutionPolicy Bypass -File build.ps1

The script compiles each line of files.txt with PNut_shell.bat and renames
each .lst, .obj and .bin it writes to .GOLD. It prints "ok" or "FAIL" for
every source, then a count of each.

build.ps1 looks for PNut_shell.bat on your PATH. If yours has another name
or lives elsewhere, give it with -Pnut:

    powershell -ExecutionPolicy Bypass -File build.ps1 -Pnut "C:\path\to\PNut_shell.bat"

If the script reports files it could not rename, the folder is probably
inside Dropbox or OneDrive. Copy it somewhere local and run it again;
re-running is safe, it just recompiles.

When every job reports done, zip each folder and send the zips back. The new
GOLDs are copied into TEST/ in the container from there.
