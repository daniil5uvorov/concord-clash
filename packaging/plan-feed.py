"""Restrict signing to the latest successful release from the project's own CI."""
from pathlib import Path
import re
import sys
from update import APP, stable, version

current = re.search(r'^Version: ([0-9.]+)-r1$', Path(sys.argv[1]).read_text(), re.M)[1]
release = stable(APP)
tag = release['tag_name']
if release['author']['login'] != 'github-actions[bot]':
    raise ValueError('only sign releases published by the build workflow')
if version(tag) < version('v' + current):
    raise ValueError('refusing to downgrade the feed')
print('tag=' + tag)
print('publish=' + str(version(tag) > version('v' + current)).lower())
