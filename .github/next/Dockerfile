# The same image as in the Dockerfile of releases. Dependabot updates both in one pull request.
FROM docker.io/library/nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce

COPY .github/next/main.conf /etc/nginx/nginx.conf
COPY .github/next/nginx.conf /etc/nginx/conf.d/default.conf
COPY build/ /usr/share/nginx/html/

EXPOSE 8080
# The user "nginx" of the image, as a number so that Kubernetes can tell that it is not root.
USER 101
