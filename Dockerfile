FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
RUN CGO_ENABLED=0 go build -trimpath -o /out/shop ./cmd/shop && \
    CGO_ENABLED=0 go build -trimpath -o /out/operator ./cmd/operator

FROM alpine:3.22 AS shop
COPY --from=build /out/shop /usr/local/bin/shop
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/shop"]

FROM alpine:3.22 AS operator
COPY --from=build /out/operator /usr/local/bin/operator
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/operator"]
