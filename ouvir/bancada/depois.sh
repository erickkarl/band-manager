until [ -f bancada/saida/completo/pt.json ] || ! tasklist //FI "IMAGENAME eq python.exe" | grep -qi python; do sleep 3; done
sleep 5
.venv2/Scripts/python -m bancada.faixas 30 20 > bancada/saida/faixas.log 2>&1
