# Prints how many arguments it received, then each on its own line.
echo "$#"
for arg in "$@"; do
    echo "[$arg]"
done
