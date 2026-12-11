FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
USER $APP_UID
WORKDIR /app
EXPOSE 8080
EXPOSE 8081

# Svelte room app (ClientApp). Built on the native build platform: the output is
# plain JS/CSS, so there is no need to emulate the target architecture here.
FROM --platform=$BUILDPLATFORM node:22-alpine AS client
WORKDIR /src/2gether-watch/ClientApp
COPY ["2gether-watch/ClientApp/package.json", "2gether-watch/ClientApp/package-lock.json", "./"]
RUN npm ci --no-audit --no-fund
COPY ["2gether-watch/ClientApp/", "./"]
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG BUILD_CONFIGURATION=Release
WORKDIR /src
COPY ["2gether-watch/2gether-watch.csproj", "2gether-watch/"]
RUN dotnet restore "2gether-watch/2gether-watch.csproj"
COPY ["2gether-watch/","2gether-watch/"]
COPY --from=client /src/2gether-watch/wwwroot/app/ 2gether-watch/wwwroot/app/
WORKDIR "/src/2gether-watch"
RUN dotnet build "./2gether-watch.csproj" -c $BUILD_CONFIGURATION -o /app/build -p:SkipClientAppBuild=true

FROM build AS publish
ARG BUILD_CONFIGURATION=Release
# Release version (from the git tag in CD); shows up as the "release" on GlitchTip errors.
ARG APP_VERSION=0.0.0
RUN dotnet publish "./2gether-watch.csproj" -c $BUILD_CONFIGURATION -o /app/publish /p:UseAppHost=false -p:SkipClientAppBuild=true -p:Version=$APP_VERSION

FROM base AS final
WORKDIR /app
COPY --from=publish /app/publish .
ENTRYPOINT ["dotnet", "2gether-watch.dll"]
