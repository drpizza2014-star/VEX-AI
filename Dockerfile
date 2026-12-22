FROM node:22-slim

WORKDIR /app/applet

ENV NODE_ENV=production
ENV PORT=8080
ENV TZ=Asia/Manila
ENV VITE_APP_URL=https://ais-pre-3vrwvrci5hduwqeehxrajr-288646127473.asia-northeast1.run.app
ENV APP_URL=https://ais-pre-3vrwvrci5hduwqeehxrajr-288646127473.asia-northeast1.run.app

COPY package*.json ./
RUN npm ci

COPY . .

RUN npm run build && npm prune --omit=dev

EXPOSE 8080

CMD ["npm", "start"]
