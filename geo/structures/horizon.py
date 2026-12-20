"""Compatibility entry point for the original Peak 9 terrain build command.

Run after geo/terrain.py. The current mesh and imagery cover the entire resort;
the generator in range.py also reproduces the former close-range terrain.
"""
if __name__ == '__main__':
    from range import mesh, colors
    mesh()
    colors()
