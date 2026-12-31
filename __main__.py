"""Start Almanax: python Almanax, or python . from this folder."""
import argparse

from almanax import server


def main() -> None:
    parser = argparse.ArgumentParser(prog="Almanax", description="Potager en Belgique : plan, soleil et ombres, cultures, calendrier.")
    parser.add_argument("--port", type=int, default=server.PORT)
    options = parser.parse_args()
    server.serve(options.port)


if __name__ == "__main__":
    main()
