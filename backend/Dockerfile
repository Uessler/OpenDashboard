FROM eclipse-temurin:25-jdk-noble AS build
WORKDIR /build

COPY gradlew build.gradle.kts settings.gradle.kts ./
COPY gradle/ gradle/
COPY src/main/ src/main/
RUN ./gradlew --no-daemon bootJar

FROM eclipse-temurin:25-jre-noble

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 opendashboard \
    && useradd --uid 10001 --gid opendashboard --no-create-home opendashboard \
    && install -d -o opendashboard -g opendashboard /data/attachments

WORKDIR /app
COPY --from=build /build/build/libs/*.jar app.jar

ENV SPRING_PROFILES_ACTIVE=prod ATTACHMENTS_DIR=/data/attachments
USER 10001:10001
EXPOSE 8080
VOLUME ["/data/attachments"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=30s --retries=3 \
    CMD ["curl", "--fail", "--silent", "--show-error", "--max-time", "2", "http://127.0.0.1:8080/actuator/health/liveness"]

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
