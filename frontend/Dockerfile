# syntax=docker/dockerfile:1

FROM node:26-alpine AS build

WORKDIR /src

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VERSAO=dev
ENV VERSAO=$VERSAO

RUN npm run build

FROM nginx:1.30-alpine

ARG VERSAO=dev
LABEL org.opencontainers.image.version="${VERSAO}"

COPY --from=build /src/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY seguranca.conf /etc/nginx/seguranca.conf

EXPOSE 80
