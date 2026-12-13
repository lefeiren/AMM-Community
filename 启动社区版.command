#!/bin/sh
cd "$(dirname "$0")" || exit 1
python3 -B -m local_market || { printf '\n请确认已安装 Python 3.9 或更高版本。按回车退出。'; read -r answer; }
