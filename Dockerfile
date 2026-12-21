FROM node:22-alpine AS frontend
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
RUN npm run build

FROM maven:3.9-eclipse-temurin-25-alpine AS build
WORKDIR /src
COPY .mvn ./.mvn
COPY pom.xml ./
COPY acceptance/pom.xml ./acceptance/
COPY common ./common
COPY operator ./operator
COPY shop ./shop
COPY --from=frontend /src/dist ./frontend/dist
# The tests need PostgreSQL, so they run outside the image build.
RUN --mount=type=cache,target=/root/.m2 mvn -B -q -pl shop,operator -am -Dmaven.test.skip=true package

FROM eclipse-temurin:25-jre-alpine AS shop
COPY --from=build /src/shop/target/shop.jar /app/shop.jar
USER 65532:65532
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=50", "-jar", "/app/shop.jar"]

FROM eclipse-temurin:25-jre-alpine AS operator
COPY --from=build /src/operator/target/operator.jar /app/operator.jar
USER 65532:65532
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=50", "-jar", "/app/operator.jar"]
