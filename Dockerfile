FROM golang:1.26-alpine@sha256:d8fb4fff81351d1107e8cf6e1e542e556dcb78bb55e70631c65813e4a4e685dd AS builder
WORKDIR /src
COPY go.mod ./
COPY policy/ policy/
ENV CGO_ENABLED=0
RUN go test ./policy && go build -trimpath -o /comment-policy ./policy

FROM alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc AS base

FROM base AS upstream
WORKDIR /src
RUN apk add --no-cache linux-headers git g++ make perl pkgconfig libtool ca-certificates \
        openssl-dev zlib-dev lmdb-dev flatbuffers-dev libsecp256k1-dev zstd-dev
# Pin the source and its submodules, build for this runtime's native libraries.
RUN git config --global http.lowSpeedLimit 1000 && git config --global http.lowSpeedTime 20 && \
    git init -q && git remote add origin https://github.com/hoytech/strfry.git && \
    git fetch --depth=1 origin e96f967323b5a8ce375e0f3417d17722d8e15402 && \
    git checkout --detach FETCH_HEAD && git submodule update --init --depth 1
# Fetch the exact gitlinks directly to avoid cloning every dependency's HEAD.
RUN cd golpe && git ls-tree -r HEAD | awk '$1=="160000" {print $3, $4}' | \
    xargs -n2 -P4 sh -ec ' \
        url=$(git config -f .gitmodules --get "submodule.$2.url"); \
        git init -q "$2"; cd "$2"; \
        for delay in 1 2 4 8; do \
            git -c http.version=HTTP/1.1 fetch --depth 1 "$url" "$1" && break; \
            sleep "$delay"; \
        done; \
        git checkout -q --detach "$1"' fetch
RUN make setup-golpe
RUN make -j2 OPT="-O2" && strip strfry

FROM base
WORKDIR /app
RUN apk add --no-cache lmdb libsecp256k1 libstdc++ zstd-libs libssl3 zlib && \
    adduser -D -H -h /app strfry && mkdir strfry-db && chown strfry:strfry strfry-db
COPY --from=upstream --chmod=0555 /src/strfry /app/strfry
COPY --from=builder --chmod=0555 /comment-policy /app/comment-policy
COPY --chmod=0444 deploy/strfry.conf /app/strfry.conf
COPY --chmod=0555 deploy/start.sh /app/start
USER strfry
RUN /app/strfry --version
ENTRYPOINT ["/app/start"]
CMD ["relay"]
