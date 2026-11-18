ARG BUILD_FROM
FROM ${BUILD_FROM}

# The server is a single esbuild bundle without native dependencies,
# so the image only needs Node.js (Alpine 3.22 ships Node 22). Alpine's Node
# comes with English locale data only; icu-data-full adds Dutch number formatting.
# Tailscale is only started when remote access is switched on.
RUN apk add --no-cache nodejs icu-data-full tailscale

COPY app/ /app/
COPY run.sh /run.sh
RUN chmod a+x /run.sh

CMD [ "/run.sh" ]
