FROM docker.io/mambaorg/micromamba:2.10.0-ubuntu24.04@sha256:c3897a06f87c1c13f038188b3665a8c4162da62eac5109ae6a939d1e290dcefa

COPY packages.txt /tmp/packages.txt
RUN micromamba create --yes --name ioc --file /tmp/packages.txt \
  && micromamba clean --all --yes

COPY fake.db /fake.db

# softIocPVA also answers over pvAccess. -S runs the IOC without a shell, which would end at once without a terminal.
ENTRYPOINT ["/opt/conda/envs/ioc/epics/bin/linux-x86_64/softIocPVA", "-S", "-d", "/fake.db"]
