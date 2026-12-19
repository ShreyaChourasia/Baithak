# One image for both Lambdas (API + Plan steps): OR-Tools is too big for a zip package.
FROM public.ecr.aws/lambda/python:3.12
COPY pyproject.toml ${LAMBDA_TASK_ROOT}/
COPY solver ${LAMBDA_TASK_ROOT}/solver
COPY backend ${LAMBDA_TASK_ROOT}/backend
COPY data ${LAMBDA_TASK_ROOT}/data
RUN pip install --no-cache-dir "${LAMBDA_TASK_ROOT}[api]" && rm -rf ${LAMBDA_TASK_ROOT}/build
CMD ["backend.lambda_api.handler"]
