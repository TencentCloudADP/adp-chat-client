import os
import re
import logging
import logging.handlers
import time
from pathlib import Path

from dotenv import load_dotenv
from sanic import Sanic

env_path = Path(__file__).resolve().parent / ".env"
logging.getLogger(__name__).warning("Loading dotenv from %s (exists=%s)", env_path, env_path.exists())
load_dotenv(env_path, override=False)

from util.module import autodiscover
from util.module import autodiscover_vendor
from util.module import autodiscover_oauth
from util.json_format import custom_dumps
from config import tagentic_config
import router
import middleware
from vendor.interface import BaseVendor
from core.oauth import CoreOAuth


class TAgenticApp(Sanic):
    vendors = {}
    apps = {}

    def __init__(self, *args, **kwargs):
        super().__init__(dumps=custom_dumps, *args, **kwargs)
        self.config.update(tagentic_config.model_dump())
        self.config.RESPONSE_TIMEOUT = tagentic_config.SERVER_RESPONSE_TIMEOUT
        self._setup_logging()

        if self.config.AUTO_CREATE_ACCOUNT:
            self._warn_auto_create_account()

        if self.config.DEV_MODE:
            self._info_dev_mode()

        # 厂商类注册
        self.vendors.update(autodiscover_vendor())
        logging.info(f'vendors: {self.vendors}')

        # OAuth提供方类注册
        autodiscover_oauth()
        logging.info(f'activated oauth_providers: {CoreOAuth.providers}')

        # 实例化应用配置
        apps = tagentic_config.APP_CONFIGS
        for app_config in apps:
            if app_config['Vendor'] in self.vendors.keys():
                application_id = app_config['ApplicationId']
                self.apps[application_id] = self.vendors[app_config['Vendor']](app_config, application_id)
            else:
                logging.error(f'Vendor {app_config["Vendor"]} not found in vendors({list(self.vendors.keys())})')
        logging.info(f'apps: {self.apps}')

    # ANSI 转义码（颜色/加粗），计算显示宽度时需忽略
    _ANSI_RE = re.compile(r'\033\[[0-9;]*m')

    @classmethod
    def _display_width(cls, text: str) -> int:
        """按终端显示宽度计算：全角/emoji 字符占 2 列，半角占 1 列，
        变体选择符（如 ⚠️ 的 U+FE0F）占 0 列"""
        width = 0
        for ch in cls._ANSI_RE.sub('', text):
            if ord(ch) == 0xFE0F:
                continue
            width += 2 if ord(ch) > 0x7F else 1
        return width

    @classmethod
    def _print_banner(cls, title: str, contents: list, border_code: str, title_code: str):
        """控制台彩色横幅：┏━┓ 圆角粗边框包裹标题与内容，横竖线同族字符，
        标题行反色居中，内容中的空字符串渲染为空行，内容文字正常色"""
        reset = '\033[0m'
        inner = 62  # 内容区显示宽度
        top = border_code + '┏' + '━' * (inner + 2) + '┓' + reset
        bottom = border_code + '┗' + '━' * (inner + 2) + '┛' + reset
        border = border_code + '┃' + reset

        def wrap(text: str) -> str:
            pad = ' ' * max(0, inner - cls._display_width(text))
            return f'{border} {text}{pad} {border}'

        # 标题反色块居中占满内容区
        title_width = cls._display_width(title)
        left = ' ' * ((inner - title_width) // 2)
        right = ' ' * (inner - title_width - len(left))
        title_line = f'{border} {title_code}{left}{title}{right}{reset} {border}'

        print('\n'.join([top, title_line, wrap(''), *[wrap(t) for t in contents], bottom]), flush=True)

    @classmethod
    def _warn_auto_create_account(cls):
        """AUTO_CREATE_ACCOUNT 免登录模式的安全提醒，红色醒目打印到服务端控制台"""
        bold, reset = '\033[1m', '\033[0m'
        red = '\033[31m'
        key = f'{bold}AUTO_CREATE_ACCOUNT{reset}'
        cls._print_banner(
            title='SECURITY WARNING / 安全提醒',
            border_code='\033[1;31m',
            title_code='\033[1;41;37m',
            contents=[
                f'{key} is enabled: anonymous access mode is ON.',
                'Anyone visiting the page automatically gets an account and',
                'can consume your Tencent Cloud ADP/LKE quota and model costs',
                'via chat, file upload and API forwarding. Accounts can be',
                'created without limit, making rate limits easy to bypass.',
                f'{red}Use with caution in production environments.{reset}',
                '',
                f'{key} 已开启：免登录模式，匿名访客可直接使用。',
                '任何访客打开页面即可自动创建账号，并可通过对话、文件上传、',
                'API 转发等接口消耗您的腾讯云 ADP/LKE 配额与模型费用；',
                '账号可被无限创建，流控容易被绕过。',
                f'{red}生产环境请谨慎开启！{reset}',
            ],
        )
        # 文件日志中保留一条可检索的单行记录
        logging.warning(
            'AUTO_CREATE_ACCOUNT enabled: anonymous access mode is ON, '
            'use with caution in production environments / 免登录模式已开启，生产环境请谨慎使用'
        )

    @classmethod
    def _info_dev_mode(cls):
        """开发环境提示，绿色打印到服务端控制台"""
        bold, reset = '\033[1m', '\033[0m'
        cls._print_banner(
            title='🚧  DEV MODE / 开发环境',
            border_code='\033[1;32m',
            title_code='\033[1;42;30m',
            contents=[
                f'您当前运行在{bold}开发环境（DEV MODE）{reset}，非生产部署。',
                '服务已启用热重载，代码改动将自动重启。',
                '接口与页面仅供本地调试使用，请勿对外暴露端口。',
            ],
        )

    def _setup_logging(self):
        """配置日志：控制台 + 本地文件持久化（按天轮转，保留 3 天）"""
        log_level = logging.getLevelNamesMapping()[self.config.LOG_LEVEL]
        log_format = '%(asctime)s - %(levelname)s - %(message)s'
        formatter = logging.Formatter(log_format)

        # 根 logger 配置
        root_logger = logging.getLogger()
        root_logger.setLevel(log_level)

        # 控制台 handler（保持原有行为）
        console_handler = logging.StreamHandler()
        console_handler.setLevel(log_level)
        console_handler.setFormatter(formatter)
        root_logger.addHandler(console_handler)

        # 文件 handler：按天轮转，保留 3 天
        log_dir = Path(__file__).resolve().parent / 'logs'
        log_dir.mkdir(exist_ok=True)
        file_handler = logging.handlers.TimedRotatingFileHandler(
            filename=log_dir / 'server.log',
            when='midnight',       # 每天午夜轮转
            interval=1,
            backupCount=3,         # 保留最近 3 天的日志
            encoding='utf-8',
        )
        file_handler.suffix = '%Y-%m-%d'  # 轮转后文件名后缀：server.log.2026-07-01
        file_handler.setLevel(log_level)
        file_handler.setFormatter(formatter)
        root_logger.addHandler(file_handler)

    def get_vendor_app(self, application_id: str) -> BaseVendor:
        if application_id in self.apps.keys():
            return self.apps[application_id]
        raise Exception(f'application_id {application_id} not found')


def create_app_with_configs() -> TAgenticApp:
    """
    create a sanic app and load configs from .env file
    """
    return TAgenticApp(__name__)


def create_app() -> TAgenticApp:
    # Set server timezone to UTC. Time display will format in client side with customer's timezone
    os.environ['TZ'] = 'UTC'
    time.tzset()

    start_time = time.perf_counter()
    app = create_app_with_configs()
    initialize_middleware(app)
    end_time = time.perf_counter()
    logging.info(f"Finished create_app ({(end_time - start_time) * 1000:.2f} ms)")
    return app


def initialize_middleware(app: TAgenticApp):
    """
    auto load all blueprints and middleware from server/router and server/middleware
    """
    autodiscover(
        app,
        [
            router,
            middleware,
        ],
        recursive=True,
    )
