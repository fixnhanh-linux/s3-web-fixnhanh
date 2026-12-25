# Dựng APK mà không cần cài Android Studio:
#   docker build -t fixnhanh-apk --build-arg SERVER_URL=https://ten-mien-cua-ban --output dist mobile/android
# Lệnh này tải bộ công cụ Android của Google và chấp nhận điều khoản của bộ công cụ đó.
FROM eclipse-temurin:21-jdk AS build
RUN apt-get update && apt-get install -y --no-install-recommends unzip curl && rm -rf /var/lib/apt/lists/*
ENV ANDROID_HOME=/sdk GRADLE=8.10.2
RUN curl -fsSLo /tmp/t.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip \
 && mkdir -p /sdk/cmdline-tools && unzip -q /tmp/t.zip -d /sdk/cmdline-tools && mv /sdk/cmdline-tools/cmdline-tools /sdk/cmdline-tools/latest \
 && curl -fsSLo /tmp/g.zip https://services.gradle.org/distributions/gradle-$GRADLE-bin.zip && unzip -q /tmp/g.zip -d /opt && rm /tmp/*.zip
RUN yes | /sdk/cmdline-tools/latest/bin/sdkmanager --licenses >/dev/null && /sdk/cmdline-tools/latest/bin/sdkmanager "platforms;android-34" "build-tools;34.0.0" >/dev/null
WORKDIR /src
COPY . .
ARG SERVER_URL=
RUN /opt/gradle-$GRADLE/bin/gradle --no-daemon -q assembleDebug -PserverUrl="$SERVER_URL"
FROM scratch
COPY --from=build /src/app/build/outputs/apk/debug/app-debug.apk /fixnhanh-s3.apk
