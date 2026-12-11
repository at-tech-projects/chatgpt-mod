import { Schema } from "effect"

type Brand = { readonly brand: unique symbol }

export class AsarFormatError extends Schema.TaggedError<AsarFormatError, Brand>()(
  "AsarFormatError",
  { message: Schema.String },
) {}

export class ExeHashError extends Schema.TaggedError<ExeHashError, Brand>()("ExeHashError", {
  occurrences: Schema.Int,
  message: Schema.String,
}) {}

export class StoreAppNotFoundError extends Schema.TaggedError<StoreAppNotFoundError, Brand>()(
  "StoreAppNotFoundError",
  { message: Schema.String },
) {}

export class AppRunningError extends Schema.TaggedError<AppRunningError, Brand>()(
  "AppRunningError",
  { pids: Schema.Array(Schema.Int), message: Schema.String },
) {}

export class BuildMissingError extends Schema.TaggedError<BuildMissingError, Brand>()(
  "BuildMissingError",
  { message: Schema.String },
) {}

export class DoctorError extends Schema.TaggedError<DoctorError, Brand>()("DoctorError", {
  message: Schema.String,
}) {}

export class ProcessError extends Schema.TaggedError<ProcessError, Brand>()("ProcessError", {
  message: Schema.String,
}) {}
