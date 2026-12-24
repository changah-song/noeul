let mockTask;
let mockOnProgress;
const mockRpc = jest.fn(async () => ({ data: null, error: null }));
const mockCreateUploadTask = jest.fn((url, uri, options, onProgress) => {
  mockOnProgress = onProgress;
  return mockTask;
});
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  FileSystemSessionType: { FOREGROUND: 1 },
  createUploadTask: (...args) => mockCreateUploadTask(...args),
}));
jest.mock('../localOwnerCoordinator', () => ({
  assertCanUploadForOwner: jest.fn(),
  isCurrentSyncGeneration: () => true,
}));
jest.mock('../supabase', () => ({
  USER_BOOKS_BUCKET: 'user-books',
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_KEY: 'key',
  supabase: {
    rpc: (...args) => mockRpc(...args),
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } }, error: null }) },
  },
}));

const { sendBookFile } = require('../bookCloudSync');

const args = {
  user: { id: 'u1' }, ownerId: 'u1', generation: 1,
  book: { cloudId: 'c1', cloudFilePath: 'u1/c1/book.pdf', format: 'pdf' },
  file: { uri: 'file:///a.pdf', size: 10 },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockTask = { uploadAsync: jest.fn(async () => ({ status: 200, body: '' })), cancelAsync: jest.fn(async () => {}) };
});

it('uploads from disk as the reader, then says the file is there', async () => {
  await expect(sendBookFile(args)).resolves.toBe(true);
  const [url, uri, options] = mockCreateUploadTask.mock.calls[0];
  expect(url).toBe('https://x.supabase.co/storage/v1/object/user-books/u1/c1/book.pdf');
  expect(uri).toBe('file:///a.pdf');
  expect(options).toEqual(expect.objectContaining({ httpMethod: 'POST', uploadType: 0 }));
  expect(options.headers).toEqual({
    Authorization: 'Bearer tok', apikey: 'key', 'Content-Type': 'application/pdf', 'x-upsert': 'true',
  });
  expect(mockRpc).toHaveBeenCalledWith('mark_user_book_file_sent', { book_id: 'c1' });
});

it('does not mark a refused upload as sent', async () => {
  mockTask.uploadAsync.mockResolvedValue({ status: 403, body: 'row-level security' });
  await expect(sendBookFile(args)).rejects.toThrow('HTTP 403');
  expect(mockRpc).not.toHaveBeenCalled();
});

it('resolves false when cancelled', async () => {
  let finish;
  mockTask.uploadAsync = () => new Promise((resolve) => { finish = resolve; });
  mockTask.cancelAsync = jest.fn(async () => finish(undefined));
  await expect(sendBookFile({ ...args, onTask: (task) => setTimeout(task.cancel, 0) })).resolves.toBe(false);
  expect(mockRpc).not.toHaveBeenCalled();
});

it('gives up on an upload that stops moving', async () => {
  jest.useFakeTimers();
  let finish;
  mockTask.uploadAsync = () => new Promise((resolve) => { finish = resolve; });
  mockTask.cancelAsync = jest.fn(async () => finish(null));
  const sending = expect(sendBookFile(args)).rejects.toThrow('timed out');
  await jest.advanceTimersByTimeAsync(50000);
  mockOnProgress({ totalBytesSent: 1, totalBytesExpectedToSend: 10 });
  await jest.advanceTimersByTimeAsync(50000);
  expect(mockTask.cancelAsync).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(20000);
  await sending;
  jest.useRealTimers();
});
