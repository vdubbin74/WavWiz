# F166/F167: WavWiz server (headless) for Linux. Multi-arch: linux/amd64, linux/arm64.
#   docker build -t docker.io/vdubbin74/wavwiz-server:0.8.2 .
#   docker buildx build --platform linux/amd64,linux/arm64 -t docker.io/vdubbin74/wavwiz-server:0.8.2 .
# See docs/DOCKER.md and docs/RASPBERRY-PI.md (0.7.0: arm64 = Raspberry Pi on 64-bit Pi OS; 0.8.0: Pi 3/4/5, Pi 4/5 recommended). 0.7.0: local audio output (ALSA) when started with --device /dev/snd --group-add <host audio GID>.

# ---- build (runs on the build machine's own arch; cross-publishes for the target) ----
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG TARGETARCH
WORKDIR /src
COPY global.json Directory.Build.props ./
COPY src/WavWiz.Core/ src/WavWiz.Core/
COPY src/WavWiz.Dsp/ src/WavWiz.Dsp/
COPY src/WavWiz.Measure/ src/WavWiz.Measure/
COPY src/WavWiz.PlayerCore/ src/WavWiz.PlayerCore/
COPY src/WavWiz.Server/ src/WavWiz.Server/
COPY assets/ assets/
RUN case "$TARGETARCH" in amd64) RID=linux-x64;; arm64) RID=linux-arm64;; *) echo "unsupported arch $TARGETARCH"; exit 1;; esac \
 && dotnet publish src/WavWiz.Server/WavWiz.Server.csproj -c Release -r $RID --self-contained false \
      -p:DebugType=none -o /app

# ---- receivers (0.8.0): AirPlay 1 receiver (shairplay) + Spotify Connect (librespot) + the event hook, for the TARGET arch ----
# Cross-built on the build machine with build/linux/build-receivers-linux.sh (same pins and patches as the Windows helpers). Debian 12 (glibc 2.36)
# so the binaries also run on the runtime image's newer glibc. RECEIVERS=0 skips this stage's work (an image without the receivers, as before 0.8.0).
FROM --platform=$BUILDPLATFORM rust:1-bookworm AS receivers
ARG TARGETARCH
ARG RECEIVERS=1
WORKDIR /src
COPY build/build-receivers.sh build/
COPY build/linux/build-receivers-linux.sh build/linux/
COPY build/receivers/ build/receivers/
RUN mkdir -p /out && if [ "$RECEIVERS" = 1 ]; then \
      case "$TARGETARCH" in amd64) RID=linux-x64;; arm64) RID=linux-arm64;; *) echo "unsupported arch $TARGETARCH"; exit 1;; esac \
   && CROSS=""; if [ "$(uname -m)" != "$( [ "$RID" = linux-arm64 ] && echo aarch64 || echo x86_64)" ]; then \
        CROSS="gcc-$( [ "$RID" = linux-arm64 ] && echo aarch64 || echo x86-64)-linux-gnu libc6-dev-$( [ "$RID" = linux-arm64 ] && echo arm64 || echo amd64)-cross"; fi \
   && apt-get update && apt-get install -y --no-install-recommends python3 cmake $CROSS && rm -rf /var/lib/apt/lists/* \
   && WAVWIZ_TOOLS_CACHE=/cache build/linux/build-receivers-linux.sh "$RID" \
   && cp -a /cache/receivers/out-$RID/bin/. /out/ && cp -a /cache/receivers/out-$RID/source /out/source && cp /cache/receivers/out-$RID/VERSIONS.txt /out/; fi

# ---- runtime ----
# 0.8.0: the dotnet host gets the one file capability cap_net_bind_service, so the non-root wavwiz user can open UDP 319/320 for AirPlay 2
# speakers (PTP); Docker's default capability set includes it. Nothing else changes.
# aspnet:10.0 = Ubuntu 24.04 "noble" (linux/amd64, linux/arm64, linux/arm/v7 manifests; WavWiz builds amd64 + arm64 only).
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
# APT_HTTPS=1: fetch Ubuntu packages over https (for build hosts whose proxy blocks plain-http apt). Default off = unchanged.
ARG APT_HTTPS=0
RUN if [ "$APT_HTTPS" = 1 ]; then sed -i 's#http://#https://#g' /etc/apt/sources.list.d/*.sources; fi \
 && apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl ca-certificates libasound2t64 libcap2-bin \
 && setcap cap_net_bind_service=+ep "$(readlink -f /usr/bin/dotnet)" \
 && apt-get purge -y libcap2-bin && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 wavwiz \
 && useradd --system --uid 10001 --gid wavwiz --home-dir /data --shell /usr/sbin/nologin wavwiz \
 && usermod -aG audio wavwiz \
 && mkdir -p /data /music && chown wavwiz:wavwiz /data
COPY --from=build /app /opt/wavwiz-server
# 0.8.0: AirPlay 1 receiver + Spotify Connect on Linux too (empty when built with RECEIVERS=0)
COPY --from=receivers /out/ /opt/wavwiz-server/receivers/
ENV WAVWIZ_DATA=/data \
    WAVWIZ_BIND=0.0.0.0 \
    WAVWIZ_ALLOW_ALL_INTERFACES=1 \
    WAVWIZ_HEADLESS=1 \
    WAVWIZ_FFMPEG=/usr/bin/ffmpeg \
    WAVWIZ_HTTP_PORT=47800 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1 \
    DOTNET_NOLOGO=1
VOLUME ["/data"]
# HTTP 47800, HTTPS 47443, audio 47801, clock 47802/udp, discovery 47803/udp, AirPlay 47804, Spotify 47805, DACP 47811, mDNS 5353/udp
EXPOSE 47800/tcp 47443/tcp 47801/tcp 47802/udp 47803/udp 47804/tcp 47805/tcp 47811/tcp 5353/udp
USER wavwiz
WORKDIR /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${WAVWIZ_HTTP_PORT}/api/v1/discover" >/dev/null || exit 1
LABEL org.opencontainers.image.title="WavWiz server" \
      org.opencontainers.image.source="https://github.com/vdubbin74/WavWiz" \
      org.opencontainers.image.version="0.9.6" \
      org.opencontainers.image.licenses="MIT"
ENTRYPOINT ["dotnet", "/opt/wavwiz-server/wavwiz-server.dll"]
