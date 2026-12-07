FROM node:20-alpine
WORKDIR /app

COPY package.json server.js ./
COPY public ./public

# 数据目录：通过 volume 持久化（云端务必挂载持久卷，否则重启会丢数据）
RUN mkdir -p /app/data
VOLUME ["/app/data"]

ENV PORT=3000
EXPOSE 3000

CMD ["node", "server.js"]
