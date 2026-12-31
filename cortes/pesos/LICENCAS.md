# Pesos dos cortes: origem e licença

| Arquivo | O que é | Licença |
|---|---|---|
| `ouvido.onnx` | Codificador de áudio **CED-mini** (`mispeech/ced-mini`), sem a última camada, convertido para ONNX com pesos de 8 bits | Apache-2.0 (texto em `APACHE-2.0.txt`), dos autores do CED. Mudança feita aqui: formato e quantização |
| `cabeca.onnx` | Rede pequena treinada neste projeto (`cortes/bancada/treinar.py`) sobre as saídas do `ouvido.onnx` | A mesma do projeto |

A cabeça foi treinada com ensaios sintéticos montados a partir de fontes abertas (`cortes/bancada/fontes.py`, `fontes_mais.py` e `conversas.py`):

- FMA (Free Music Archive): faixas CC BY, CC BY-SA, CC0 e domínio público. Cada faixa tem a sua licença e o seu autor no catálogo do FMA.
- BabySlakh, AAM, GuitarSet, Groove MIDI Dataset: CC BY 4.0.
- FLEURS e AMI Meeting Corpus: CC BY 4.0.
- 31 trechos de podcasts do Internet Archive publicados como CC BY, CC BY-SA ou domínio público (`conversas.py`).

Para escolher ajustes e medir, sem entrar no treino da cabeça, a bancada também usa RWC, JamALT e gravações de ensaio publicadas no Internet Archive. Nenhum áudio vai junto com o projeto.

Refazer: `python exportar.py ouvido mini ../pesos/ouvido.onnx` e `python exportar.py cabeca <pesos.pt> ../pesos/cabeca.onnx`, na pasta `cortes/bancada`.
