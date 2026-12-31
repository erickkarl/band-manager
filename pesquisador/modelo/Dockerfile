# llama-server (llama.cpp) para Linux x86_64 com AVX-512, num arquivo só de ~20 MB.  docker build -t bm-llama pesquisador/modelo
# Compilado no mesmo Debian 13 (trixie) da imagem node:26-slim; na imagem final basta: COPY --from=bm-llama /llama-server /usr/local/bin/
# Em processador sem AVX-512 ele morre com "Illegal instruction": use --build-arg AVX512=OFF.
FROM debian:trixie-slim AS compilar
ARG LLAMA_REF=v1.2.0
ARG LLAMA_COMMIT=7b923e60af99239b876f33c192b736623ab573cf
ARG AVX512=ON
ARG FIOS=4
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates cmake g++ make && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 -b $LLAMA_REF https://github.com/ggml-org/llama.cpp /src && test "$(git -C /src rev-parse HEAD)" = "$LLAMA_COMMIT"
RUN cd /src && nice -n 19 cmake -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
    -DGGML_SSE42=ON -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DGGML_BMI2=ON \
    -DGGML_AVX512=$AVX512 -DGGML_AVX512_VBMI=$AVX512 -DGGML_AVX512_VNNI=$AVX512 -DGGML_AVX512_BF16=$AVX512 -DGGML_AVX_VNNI=$AVX512 \
    -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_UI=OFF \
 && nice -n 19 cmake --build build -j$FIOS --target llama-server && strip build/bin/llama-server && build/bin/llama-server --version

FROM scratch
COPY --from=compilar /src/build/bin/llama-server /llama-server
