FROM rust:1.100.0-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
    git ca-certificates curl python3-venv build-essential cmake clang libclang-dev \
    perl pkg-config ninja-build xz-utils && rm -rf /var/lib/apt/lists/*
ENV PATH="/venv/bin:${PATH}" WORK=/data BIND=0.0.0.0 CARGO_BUILD_JOBS=4
RUN python3 -m venv /venv && pip install --no-cache-dir ziglang==0.17.0 cargo-zigbuild==0.23.0 && \
    ln -sf "$(python3 -c 'import ziglang;print(next(iter(ziglang.__path__)))')/zig" /venv/bin/zig && zig version && \
    rustup target add aarch64-unknown-linux-musl x86_64-unknown-linux-musl
RUN git clone https://github.com/openwrt/usign.git /tmp/usign && \
    git -C /tmp/usign checkout c4c72b1b07945ee192361dc751291a7c98d6adcd && \
    cmake -S /tmp/usign -B /tmp/u && cmake --build /tmp/u && cp /tmp/u/usign /usr/local/bin/ && rm -rf /tmp/usign /tmp/u
RUN case "$(uname -m)" in \
      x86_64) arch=amd64; hash=a559745c9de96101f77cab4a71c396556181b748fcade73e51cc5a6268dcecad ;; \
      aarch64) arch=arm64; hash=e227cff8f0458b9754c9fa8747d094237b34be0ad5466d6fc89d7cee542963a8 ;; \
      *) exit 1 ;; esac && \
    curl -fsSL --retry 3 "https://github.com/upx/upx/releases/download/v5.3.1/upx-5.3.1-${arch}_linux.tar.xz" -o /tmp/upx.tar.xz && \
    echo "$hash  /tmp/upx.tar.xz" | sha256sum -c - && \
    tar -xJf /tmp/upx.tar.xz -C /usr/local/bin --strip-components=1 "upx-5.3.1-${arch}_linux/upx" && upx --version
RUN useradd --create-home worker && mkdir /data && chown worker /data
WORKDIR /app
COPY *.py /app/builder/
USER worker
ENV CARGO_HOME=/data/cargo ZIG_GLOBAL_CACHE_DIR=/data/zig-cache
EXPOSE 8787
CMD ["python3","-m","builder.server"]
