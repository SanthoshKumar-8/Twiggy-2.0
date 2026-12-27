FROM node:22-slim
WORKDIR /app
COPY . .
ENV HOST=0.0.0.0 PORT=3000 TWIGGY_DB=/data/twiggy.sqlite
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "server.js"]
