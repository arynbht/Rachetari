/** A refusal or bad input: the message goes to stderr, the code is the exit code. */
export class Refusal extends Error {
  constructor(
    message: string,
    readonly code = 1,
  ) {
    super(message);
  }
}
