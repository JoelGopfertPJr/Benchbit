#!/bin/sh
# Gera os ficheiros para descarregar (extensão do Chrome e scripts SAP GUI) em public/
set -e
cd "$(dirname "$0")/.."
rm -rf .zip && mkdir -p .zip
cp -r extension .zip/benchbit-recorder && cp -r tools/sap-gui .zip/benchbit-sapgui
(cd .zip && zip -q -r ../public/benchbit-recorder.zip benchbit-recorder && zip -q -r ../public/benchbit-sapgui.zip benchbit-sapgui)
rm -rf .zip
