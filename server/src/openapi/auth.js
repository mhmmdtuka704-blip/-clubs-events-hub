// OpenAPI fragment for accounts and sessions. Paths are relative to the /api server URL.
const json = (schema) => ({ 'application/json': { schema } });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const failure = (description) => ({ description, content: json(ref('ApiError')) });
const bearer = [{ bearerAuth: [] }];

const unauthenticated = failure(
  'No bearer token was sent (UNAUTHENTICATED), or it is invalid, expired or belongs to a deleted account (INVALID_TOKEN). The response includes `WWW-Authenticate: Bearer`.',
);
const tooLarge = failure('The request body is larger than 64 KB (BODY_TOO_LARGE).');

export const authPaths = {
  '/auth/register': {
    post: {
      summary: 'Create an account',
      description:
        'Emails are trimmed and lower-cased, and are unique regardless of letter case. Passwords are stored only as bcrypt hashes. Passwords must be 8 to 72 bytes (bcrypt ignores anything longer) and include a letter and a number. Names use 2 to 60 characters. The token expires after 12 hours.',
      tags: ['Accounts'],
      requestBody: { required: true, content: json(ref('RegisterRequest')) },
      responses: {
        201: {
          description: 'The account was created and signed in.',
          content: json(ref('AuthSession')),
        },
        400: failure(
          'A field is invalid, with messages in `error.fields` (VALIDATION_ERROR), or the body is not valid JSON (INVALID_JSON).',
        ),
        409: failure('An account with this email already exists (EMAIL_TAKEN).'),
        413: tooLarge,
      },
    },
  },
  '/auth/login': {
    post: {
      summary: 'Sign in',
      description:
        'An unknown email and a wrong password get the same 401, so the response does not reveal whether an account exists.',
      tags: ['Accounts'],
      requestBody: { required: true, content: json(ref('LoginRequest')) },
      responses: {
        200: { description: 'The credentials are correct.', content: json(ref('AuthSession')) },
        400: failure('The email or password is missing or malformed (VALIDATION_ERROR).'),
        401: failure('The email or password is incorrect (INVALID_CREDENTIALS).'),
        413: tooLarge,
      },
    },
  },
  '/users/me': {
    get: {
      summary: 'Read your own profile',
      description: 'There is no route for other users. The id always comes from the token.',
      tags: ['Accounts'],
      security: bearer,
      responses: {
        200: { description: 'The signed-in user.', content: json(ref('User')) },
        401: unauthenticated,
      },
    },
    patch: {
      summary: 'Change your name and/or email',
      description:
        'Send either field or both. Fields that are not sent keep their value. Any other property, including `id`, is ignored. The current token stays valid after an email change.',
      tags: ['Accounts'],
      security: bearer,
      requestBody: { required: true, content: json(ref('UpdateProfileRequest')) },
      responses: {
        200: { description: 'The updated user.', content: json(ref('User')) },
        400: failure('Nothing to update, or a field is invalid (VALIDATION_ERROR).'),
        401: unauthenticated,
        409: failure('Another account already uses this email (EMAIL_TAKEN).'),
        413: tooLarge,
      },
    },
    delete: {
      summary: 'Delete your account',
      description:
        'Requires the account password in the request body as confirmation. Deletion follows the database foreign keys: your RSVPs are removed with the account, but while you still own clubs (`clubs.owner_id`) or created events (`events.creator_id`) the request fails with 409 and nothing is deleted. Remove or reassign those first. The token stops working once the account is gone.',
      tags: ['Accounts'],
      security: bearer,
      requestBody: { required: true, content: json(ref('DeleteAccountRequest')) },
      responses: {
        204: { description: 'The account was deleted. The body is empty.' },
        400: failure('The password is missing (VALIDATION_ERROR).'),
        401: unauthenticated,
        403: failure(
          'The password is wrong (INCORRECT_PASSWORD). The session itself is still valid.',
        ),
        409: failure('The account still owns clubs or events (ACCOUNT_HAS_DEPENDENCIES).'),
        413: tooLarge,
      },
    },
  },
};

export const authSchemas = {
  User: {
    type: 'object',
    required: ['id', 'name', 'email'],
    description: 'The public profile. The password hash is never returned.',
    properties: {
      id: { type: 'string', description: 'Opaque text id.' },
      name: { type: 'string', minLength: 2, maxLength: 60 },
      email: { type: 'string', format: 'email', description: 'Lower-case.' },
    },
  },
  AuthSession: {
    type: 'object',
    required: ['token', 'user'],
    properties: {
      token: {
        type: 'string',
        description:
          'HS256 JWT. Send it as `Authorization: Bearer <token>`. Expires after 12 hours.',
      },
      user: ref('User'),
    },
  },
  RegisterRequest: {
    type: 'object',
    required: ['name', 'email', 'password', 'confirmPassword'],
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 60, example: 'Alex Morgan' },
      email: { type: 'string', maxLength: 254, example: 'alex@example.com' },
      password: {
        type: 'string',
        minLength: 8,
        description: 'At most 72 bytes, with a letter and a number.',
        example: 'a-sample-pass-1',
      },
      confirmPassword: { type: 'string', description: 'Must equal `password`.' },
    },
  },
  LoginRequest: {
    type: 'object',
    required: ['email', 'password'],
    properties: {
      email: { type: 'string', maxLength: 254, example: 'alex@example.com' },
      password: { type: 'string', example: 'a-sample-pass-1' },
    },
  },
  UpdateProfileRequest: {
    type: 'object',
    minProperties: 1,
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 60 },
      email: { type: 'string', maxLength: 254 },
    },
  },
  DeleteAccountRequest: {
    type: 'object',
    required: ['password'],
    properties: { password: { type: 'string', description: 'The account password.' } },
  },
};
