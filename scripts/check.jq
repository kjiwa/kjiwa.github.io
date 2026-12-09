def int: type == "number" and . == floor;
def cell: type == "array" and length == 2 and all(.[]; int)
  and .[0] >= 0 and .[0] <= 255 and .[1] >= 0 and .[1] <= 1;

type == "object" and keys == ["cells"] and (.cells | type == "array" and all(.[]; cell))
