import { describe, expect, it } from "vitest";
import { redact, shorten } from "../../src/core/redact";

// Mọi giá trị là chuỗi GIẢ đúng hình dạng (không phải khóa thật). [tên, đầu vào, phần bí mật không được còn lại].
const LEAKS: Array<[string, string, string]> = [
  // --- nhà cung cấp ---
  ["Anthropic (log)", "ANTHROPIC_API_KEY loaded: sk-ant-api03-Zx9Qw8Er7Ty6Ui5Op4As3Df2Gh1Jk0Lm-AbCdEfGh", "Zx9Qw8Er7Ty6Ui5Op4As3Df2Gh1Jk0Lm"],
  ["OpenAI sk-proj có gạch dưới", "curl -H 'x: sk-proj-Ab1_Cd2-Ef3Gh4Ij5Kl6Mn7Op8Qr9St0' api", "Ab1_Cd2-Ef3Gh4Ij5Kl6Mn7Op8Qr9St0"],
  ["OpenAI cũ 48 ký tự", "sk-Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0Uv1Wx2Yz3Ab4Cd5Ef6", "Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0Uv1Wx2Yz3"],
  ["OpenAI org/svcacct", "sk-svcacct-Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0", "Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0"],
  ["Google OAuth token", "ya29.a0AfH6SMBx1y2z3A4b5C6d7E8f9G0h1I2j3K4l5M6n7O8p9Q0r", "a0AfH6SMBx1y2z3A4b5C6d7E8f9G0h1I2j3K4l5M6n7O8p9Q0r"],
  ["Google client secret", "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", "Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9S"],
  ["Google API trong URL", "https://maps.googleapis.com/maps/api/geocode/json?address=x&key=AIzaSyA1b2C3d4E5f6G7h8I9j0KlMnOpQrStUvW", "SyA1b2C3d4E5f6G7h8I9j0KlMnOpQrStUvW"],
  ["AWS secret dạng JSON", '{"aws_secret_access_key": "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"}', "wJalrXUtnFEMI/K7MDENG"],
  ["AWS secret dòng lệnh", "aws configure set aws_secret_access_key wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "wJalrXUtnFEMI/K7MDENG"],
  ["AWS session token", "AWS_SESSION_TOKEN=IQoJb3JpZ2luX2VjEJr//////////wEaCXVzLWVhc3QtMSJHMEUCIQD", "IQoJb3JpZ2luX2VjEJr"],
  ["Azure client secret", "AZURE_CLIENT_SECRET=Abc8Q~xYz1234567890abcdefghijklmnopqrs", "Abc8Q~xYz1234567890abcdefghijklmnopqrs"],
  ["Azure SAS token", "https://acct.blob.core.windows.net/c/b?sv=2022-11-02&ss=b&sig=Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA%3D%3D&se=2030-01-01", "Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA"],
  ["Azure SharedAccessKey", "Endpoint=sb://x.servicebus.windows.net/;SharedAccessKeyName=root;SharedAccessKey=Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA==", "Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA"],
  ["Slack bot", "xoxb-123456789012-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx", "AbCdEfGhIjKlMnOpQrStUvWx"],
  ["Slack user xoxp", "xoxp-123456789012-123456789012-123456789012-abcdef0123456789abcdef0123456789", "abcdef0123456789abcdef0123456789"],
  ["Slack app xapp", "xapp-1-A0123456789-1234567890123-abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789", "abcdef0123456789abcdef0123456789abcdef"],
  ["Slack webhook", "https://hooks.slack.com/services/T01234567/B01234567/AbCdEfGhIjKlMnOpQrStUvWx", "AbCdEfGhIjKlMnOpQrStUvWx"],
  ["Discord webhook", "https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdEfGhIjKlMnOpQrStUvWxYz", "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"],
  ["Stripe whsec", "whsec_AbCdEfGhIjKlMnOpQrStUvWxYz012345", "AbCdEfGhIjKlMnOpQrStUvWxYz012345"],
  ["Stripe pk/sk test", "sk_test_4eC39HqLyjWDarjtT1zdp7dc", "4eC39HqLyjWDarjtT1zdp7dc"],
  ["GitHub OAuth gho", "gho_16C7e42F292c6912E7710c838347Ae178B4a", "16C7e42F292c6912E7710c838347Ae178B4a"],
  ["GitHub URL nhúng token", "git clone https://ghp_16C7e42F292c6912E7710c838347Ae178B4a@github.com/o/r.git", "16C7e42F292c6912E7710c838347Ae178B4a"],
  ["GitHub x-access-token", "https://x-access-token:v1.0123456789abcdef0123456789abcdef01234567@github.com/o/r", "0123456789abcdef0123456789abcdef01234567"],
  ["npm _authToken (.npmrc)", "//registry.npmjs.org/:_authToken=npm_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789", "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"],
  ["npm _authToken cũ (uuid)", "//registry.npmjs.org/:_authToken=00112233-4455-6677-8899-aabbccddeeff", "00112233-4455-6677-8899-aabbccddeeff"],
  ["PyPI", "twine upload -u __token__ -p pypi-AgEIcHlwaS5vcmcCJDEyMzQ1Njc4LTkwYWItY2RlZi0xMjM0LTU2Nzg5MGFiY2RlZgACKlszLCJhYmMiXQAABiB", "AgEIcHlwaS5vcmcCJDEyMzQ1Njc4"],
  ["PyPI trong .pypirc", "password = pypi-AgEIcHlwaS5vcmcCJDEyMzQ1Njc4LTkwYWItY2RlZi0xMjM0LTU2Nzg5MGFiY2RlZgACKlszLCJhYmMiXQAABiB", "AgEIcHlwaS5vcmcCJDEyMzQ1Njc4"],
  ["Twilio SK", "SK0123456789abcdef0123456789abcdef", "0123456789abcdef0123456789abcdef"],
  ["SendGrid", "SG.AbCdEfGhIjKlMnOpQrStUv.AbCdEfGhIjKlMnOpQrStUvWxYz0123456789AbCdEfG", "AbCdEfGhIjKlMnOpQrStUv"],
  ["Mailgun", "key-0123456789abcdef0123456789abcdef", "0123456789abcdef0123456789abcdef"],
  ["Docker/DockerHub PAT", "docker login -u me -p dckr_pat_AbCdEfGhIjKlMnOpQrStUvWxYz0", "AbCdEfGhIjKlMnOpQrStUvWxYz0"],
  ["Vercel/Netlify bearer trong header curl", "curl -H \"Authorization: Bearer nfp_AbCdEfGhIjKlMnOpQrStUv\" https://api", "nfp_AbCdEfGhIjKlMnOpQrStUv"],
  // --- header / cookie / JWT ---
  ["Authorization: Bearer", "Authorization: Bearer 1a2b3c4d5e6f7a8b9c0d", "1a2b3c4d5e6f7a8b9c0d"],
  ["Authorization token (không Bearer)", "Authorization: token ghx_0123456789abcdefghij", "0123456789abcdefghij"],
  ["X-Api-Key header", "curl -H 'X-Api-Key: 0123456789abcdef0123456789abcdef' https://x", "0123456789abcdef0123456789abcdef"],
  ["x-auth-token header", "x-auth-token: 0123456789abcdef0123456789abcdef", "0123456789abcdef0123456789abcdef"],
  ["Proxy-Authorization", "Proxy-Authorization: Basic dXNlcjpwYXNzd29yZDEyMzQ=", "dXNlcjpwYXNzd29yZDEyMzQ"],
  ["Cookie session", "Cookie: sessionid=0123456789abcdef0123456789abcdef; csrftoken=AbCdEfGhIjKlMnOpQrStUvWxYz012345", "0123456789abcdef0123456789abcdef"],
  ["Cookie curl -b", "curl -b 'session=0123456789abcdef0123456789abcdef; theme=dark' https://x", "0123456789abcdef0123456789abcdef"],
  ["Set-Cookie", "Set-Cookie: connect.sid=s%3A0123456789abcdef0123456789abcdef.AbCdEf; Path=/; HttpOnly", "0123456789abcdef0123456789abcdef"],
  ["JWT trong cookie", "Cookie: token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U", "dozjgNryP4J3jVmNHl0w5N"],
  ["JWT chữ ký rỗng (alg none)", "eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjM0NTY3ODkwIn0.", "eyJzdWIiOiIxMjM0NTY3ODkwIn0"],
  // --- chuỗi kết nối ---
  ["redis://:pass@", "redis://:S3cr3tPass@cache.local:6379/0", "S3cr3tPass"],
  ["amqp", "amqp://guest:S3cr3tPass@rabbit:5672/vhost", "S3cr3tPass"],
  ["mysql ký tự @ trong mật khẩu", "mysql://root:p%40ss@db:3306/app", "p%40ss"],
  ["https basic auth", "https://deploy:S3cr3tPass@example.com/path", "S3cr3tPass"],
  ["ftp", "ftp://user:S3cr3tPass@ftp.example.com/f", "S3cr3tPass"],
  ["JDBC", "jdbc:postgresql://db:5432/app?user=me&password=S3cr3tPass", "S3cr3tPass"],
  ["ODBC Pwd", "Driver={SQL Server};Server=x;Uid=sa;Pwd=S3cr3tPass;", "S3cr3tPass"],
  ["SQL Server connection string", "Server=tcp:x.database.windows.net;User ID=sa;Password=S3cr3tPass;Encrypt=True", "S3cr3tPass"],
  ["mongodb có tham số", "mongodb://u:S3cr3tPass@h1:27017,h2:27017/db?replicaSet=rs0&authSource=admin", "S3cr3tPass"],
  // --- cấu hình ---
  ["JSON khóa lồng", '{"db":{"password":"S3cr3tPass","host":"x"}}', "S3cr3tPass"],
  ["JSON client_secret", '{"client_secret": "AbCdEfGhIjKlMnOpQrStUv"}', "AbCdEfGhIjKlMnOpQrStUv"],
  ["JSON private_key_id + access_token", '{"access_token":"AbCdEfGhIjKlMnOpQrStUv","expires":3600}', "AbCdEfGhIjKlMnOpQrStUv"],
  ["JSON refresh_token", '{"refresh_token":"1//0gAbCdEfGhIjKlMnOpQrStUvWx"}', "0gAbCdEfGhIjKlMnOpQrStUvWx"],
  ["YAML password", "database:\n  password: S3cr3tPass\n  host: x", "S3cr3tPass"],
  ["YAML api_key có nháy", "api_key: 'AbCdEfGhIjKlMnOpQrStUv'", "AbCdEfGhIjKlMnOpQrStUv"],
  ["YAML secret_key", "secret_key: AbCdEfGhIjKlMnOpQrStUv", "AbCdEfGhIjKlMnOpQrStUv"],
  [".env có export", "export DATABASE_PASSWORD=S3cr3tPass", "S3cr3tPass"],
  [".env nháy kép chứa khoảng trắng", 'SECRET_KEY="a long secret with spaces"', "a long secret with spaces"],
  [".env nhiều dòng", "A=1\nSTRIPE_SECRET=abcdef0123456789\nB=2", "abcdef0123456789"],
  ["TOML", 'token = "AbCdEfGhIjKlMnOpQrStUv"', "AbCdEfGhIjKlMnOpQrStUv"],
  ["PowerShell $env:", '$env:OPENAI_API_KEY = "AbCdEfGhIjKlMnOpQrStUv"', "AbCdEfGhIjKlMnOpQrStUv"],
  ["PowerShell SecureString", 'ConvertTo-SecureString "S3cr3tPass" -AsPlainText -Force', "S3cr3tPass"],
  ["cmd set", "set API_TOKEN=AbCdEfGhIjKlMnOpQrStUv", "AbCdEfGhIjKlMnOpQrStUv"],
  ["setx", 'setx GITHUB_TOKEN "AbCdEfGhIjKlMnOpQrStUv"', "AbCdEfGhIjKlMnOpQrStUv"],
  ["docker -e", "docker run -e DB_PASSWORD=S3cr3tPass img", "S3cr3tPass"],
  ["mysql -p liền", "mysql -u root -pS3cr3tPass db", "S3cr3tPass"],
  ["sshpass -p", "sshpass -p S3cr3tPass ssh me@host", "S3cr3tPass"],
  ["curl -u user:pass", "curl -u admin:S3cr3tPass https://x", "S3cr3tPass"],
  ["curl --user", "curl --user admin:S3cr3tPass https://x", "S3cr3tPass"],
  ["--password=", "app --password=S3cr3tPass --port 1", "S3cr3tPass"],
  ["--client-secret", "az login --service-principal --client-secret S3cr3tPassXyz", "S3cr3tPassXyz"],
  ["-p password (docker login)", "docker login -u me -p S3cr3tPass", "S3cr3tPass"],
  // --- query ---
  ["URL ?token=", "https://api.example.com/v1/items?token=AbCdEf0123456789&page=2", "AbCdEf0123456789"],
  ["URL &api_key=", "https://api.example.com/v1/items?page=2&api_key=AbCdEf0123456789", "AbCdEf0123456789"],
  ["URL &access_token=", "https://x/cb?code=1&access_token=AbCdEf0123456789&state=z", "AbCdEf0123456789"],
  ["URL ?key=", "https://x/api?key=AbCdEf0123456789", "AbCdEf0123456789"],
  ["URL ?sig=", "https://x/api?sig=AbCdEf0123456789xyz", "AbCdEf0123456789xyz"],
  ["URL ?password=", "https://x/login?user=a&password=S3cr3tPass", "S3cr3tPass"],
  ["URL ?secret=", "https://x/hook?secret=S3cr3tPass", "S3cr3tPass"],
  ["URL #access_token= (fragment)", "https://x/cb#access_token=AbCdEf0123456789&token_type=bearer", "AbCdEf0123456789"],
  // --- khóa nhiều dòng / dài ---
  ["PEM OPENSSH", "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmU\nAAAAB3NzaC1lZDI1NQAAACD\n-----END OPENSSH PRIVATE KEY-----", "b3BlbnNzaC1rZXktdjEAAAAABG5vbmU"],
  ["PEM EC", "-----BEGIN EC PRIVATE KEY-----\nMHcCAQEEIOxx\n-----END EC PRIVATE KEY-----", "MHcCAQEEIOxx"],
  ["PEM ENCRYPTED", "-----BEGIN ENCRYPTED PRIVATE KEY-----\nMIIFHDBOBgkqhkiG9w0BBQ0wQTApBgkqhkiG9w0BBQwwHAQI\n-----END ENCRYPTED PRIVATE KEY-----", "MIIFHDBOBgkqhkiG9w0BBQ0w"],
  ["PEM PGP", "-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQdGBF9abcdefghijklmnop\n-----END PGP PRIVATE KEY BLOCK-----", "lQdGBF9abcdefghijklmnop"],
  ["PEM cắt dở (không có END)", "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC", "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC"],
  ["PEM trên một dòng (\\n literal trong JSON)", '{"private_key":"-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\\n-----END PRIVATE KEY-----\\n"}', "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC"],
  ["base64 dài sau khóa", "token: " + "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0123456789".repeat(4), "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo"],
  ["base64 dài trần (>=80 ký tự)", "echo " + "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=", "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5"],
  // --- tiếng Việt ---
  ["mật khẩu: ", "mật khẩu: S3cr3tPass", "S3cr3tPass"],
  ["Mật khẩu = ", "Mật khẩu = S3cr3tPass nhé", "S3cr3tPass"],
  ["mật khẩu là", "mật khẩu là S3cr3tPass", "S3cr3tPass"],
  ["mat khau không dấu", "mat khau: S3cr3tPass", "S3cr3tPass"],
  ["mã bí mật / khóa bí mật", "khóa bí mật: AbCdEfGhIjKl123", "AbCdEfGhIjKl123"],
  ["mã thông báo (token)", "mã thông báo: AbCdEfGhIjKl123456", "AbCdEfGhIjKl123456"],
  ["password: tiếng Anh dạng câu", "the password is S3cr3tPass ok", "S3cr3tPass"],
  ["pass:", "pass: S3cr3tPass", "S3cr3tPass"],
  ["Unicode che giấu (full-width =)", "PASSWORD＝S3cr3tPass", "S3cr3tPass"],
];

describe("redact: bộ mẫu thực tế (không được lọt)", () => {
  it.each(LEAKS)("%s", (_n, input, secret) => {
    const out = redact(input);
    expect(out, out).not.toContain(secret);
    // shorten (đường vào UI) cũng phải che
    expect(shorten(input, 4000)).not.toContain(secret);
  });
});

const SAFE: Array<[string, string]> = [
  ["hash git 40", "commit 9fceb02d0ae598e95dc970b74767f19372d61af8 fix"],
  ["sha256 (64 hex) không thể phân biệt với khóa hex trần nên được giữ", "sha256sum: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 file.zip"],
  ["hash git ngắn", "git show 9fceb02 --stat"],
  ["git log --oneline", "9fceb02 fix(auth): sửa lỗi\n1a2b3c4 feat: thêm"],
  ["UUID", "session 123e4567-e89b-12d3-a456-426614174000 started"],
  ["sha256 trong lockfile (integrity)", "integrity sha512-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789AbCdEfGhIjKl== resolved"],
  ["đường dẫn Windows", "C:\\Users\\me\\project\\src\\auth\\token-store.ts"],
  ["đường dẫn Unix dài", "/home/me/projects/agent-island/src/main/permissions.ts"],
  ["đường dẫn có chữ secret", "src/secrets/README.md và docs/password-policy.md"],
  ["câu thường có 'token'", "Hàm này kiểm tra token hết hạn rồi làm mới token"],
  ["câu tiếng Anh 'token'", "We refresh the token when it expires and the password field is hidden."],
  ["câu 'password' không giá trị", "Please reset your password in settings."],
  ["tiếng Việt 'mật khẩu' không giá trị", "Người dùng cần đổi mật khẩu định kỳ."],
  ["tên biến, không gán", "const tokenizer = new Tokenizer(); keyboard.press('a')"],
  ["monkey / turkey / keyword", "monkey turkey keyword hotkey keys.map"],
  ["lệnh npm", "npm install --save-dev vitest@3"],
  ["URL thường", "https://example.com/docs/api?page=2&sort=asc&q=hello"],
  ["URL có key= trong từ khác", "https://example.com/?monkey=banana&hotkey=ctrl"],
  ["email", "liên hệ me@example.com"],
  ["số điện thoại / ngày", "gọi 0912345678 vào 2026-12-17T10:30:54Z"],
  ["tên khóa i18n", "t('auth.tokenExpired') và t('settings.keyboard')"],
  ["JSON bình thường", '{"name":"agent-island","version":"1.0.0","private":true}'],
  ["văn bản diff", "- const a = 1;\n+ const a = 2;"],
  ["mã màu hex", "color: #ff9f0a; background: #1d1d20"],
  ["dòng git push", "git push origin feat/permission-robustness"],
];

describe("redact: không báo nhầm", () => {
  it.each(SAFE)("%s", (_n, s) => {
    expect(redact(s)).toBe(s);
  });
});

describe("redact: hiệu năng (không ReDoS)", () => {
  const MB = 1_000_000;
  const adversarial: Array<[string, string]> = [
    ["chữ cái lặp", "a".repeat(MB)],
    ["khoảng trắng", " ".repeat(MB)],
    ["xuống dòng", "\n".repeat(MB)],
    ["KEY lặp không giá trị", "KEY".repeat(MB / 3)],
    ["KEY= lặp", "KEY=".repeat(MB / 4)],
    ["tên khóa dài rồi hết", "A".repeat(MB) + "KEY"],
    ["BEGIN PRIVATE KEY không kết thúc", "-----BEGIN PRIVATE KEY-----" + "A".repeat(MB)],
    ["nhiều BEGIN", "-----BEGIN PRIVATE KEY-----\n".repeat(MB / 28)],
    ["// lặp (chuỗi kết nối)", "//a:".repeat(MB / 4)],
    ["://u:p lặp, không @", "postgres://u:" + "p".repeat(MB)],
    ["user:pass lặp không @", "x://" + "u:".repeat(MB / 2)],
    ["Bearer + rác", "Bearer " + "a".repeat(MB)],
    ["Bearer lặp", "Bearer ".repeat(MB / 7)],
    ["dấu nháy mở không đóng", 'password="' + "x".repeat(MB)],
    ["dấu nháy lặp", 'password="x'.repeat(MB / 11)],
    ["JWT lặp", "eyJ".repeat(MB / 3)],
    ["eyJ + chấm", "eyJ" + "a".repeat(20) + "." + "a".repeat(MB)],
    ["base64 dài", "QUJD".repeat(MB / 4)],
    ["URL query dài", "https://x/?" + "a=b&".repeat(MB / 4)],
    ["mật khẩu: lặp", "mật khẩu: ".repeat(MB / 10)],
    ["Unicode", "ệ".repeat(MB)],
    ["a: lặp (nhiều đầu 'tên: giá trị')", "a:".repeat(MB / 2)],
    ["dấu = lặp", "=".repeat(MB)],
    ["curl -u lặp", "curl -u ".repeat(MB / 8)],
    ["cờ --token lặp", "--token ".repeat(MB / 8)],
    ["dấu gạch lặp", "-".repeat(MB)],
    ["hỗn hợp nhiều mẫu", "password=x https://a?b=c Bearer aaaaaaaa1 ".repeat(MB / 40)],
  ];
  it.each(adversarial)("1 MB %s", (_n, input) => {
    const t = performance.now();
    redact(input);
    const ms = performance.now() - t;
    // Mục tiêu ~200 ms; trần rộng 1500 ms để không flaky trên máy chậm/CI, nhưng vẫn bắt được tăng trưởng bậc hai (hàng chục giây).
    expect(ms).toBeLessThan(1500);
  });

  it("shorten 1 MB cũng nhanh", () => {
    const t = performance.now();
    shorten("password=" + "x".repeat(MB), 80);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
